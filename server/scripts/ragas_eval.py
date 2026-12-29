import argparse, json, os, re, time
from ragas import EvaluationDataset, evaluate
from ragas.run_config import RunConfig
from ragas.llms import LangchainLLMWrapper
from ragas.embeddings import LangchainEmbeddingsWrapper
from ragas.metrics import Faithfulness, LLMContextPrecisionWithReference, LLMContextPrecisionWithoutReference, LLMContextRecall, FactualCorrectness, ResponseRelevancy, ContextRelevance
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings

p = argparse.ArgumentParser()
p.add_argument('--in', dest='inp', required=True)
p.add_argument('--out', required=True)
p.add_argument('--limit', type=int, default=0)
p.add_argument('--model', default='gemini-3.5-flash-lite')
p.add_argument('--embed-model', default='gemini-embedding-001')
p.add_argument('--batch', type=int, default=5)
p.add_argument('--pause', type=int, default=20)
a = p.parse_args()

keys = next(l.split('=', 1)[1].strip().split(',') for l in open('.env') if l.startswith('GEMINI_API_KEYS='))
rows = [r for r in json.load(open(a.inp))['rows'] if r.get('answer') and r.get('context')]
if a.limit:
    rows = rows[:a.limit]
with_reference = all(r.get('reference') for r in rows)

def ctxs(c):
    return [s.strip() for s in re.split(r'\n(?=Source: )', c) if s.strip()]

def metrics():
    if with_reference:
        return [Faithfulness(), LLMContextPrecisionWithReference(), LLMContextRecall(), FactualCorrectness(), ResponseRelevancy()]
    return [Faithfulness(), LLMContextPrecisionWithoutReference(), ResponseRelevancy(), ContextRelevance()]

n_metrics = len(metrics())
partial = a.out + '.partial.json'
done = json.load(open(partial)) if os.path.exists(partial) else {}

for i in range(0, len(rows), a.batch):
    batch = rows[i:i + a.batch]
    if all(sum(v is not None for v in done.get(r['id'], {}).values()) >= n_metrics for r in batch):
        continue
    best, best_scored = None, -1
    for attempt in range(min(len(keys), 3)):
        key = keys[(i // a.batch + attempt) % len(keys)]
        llm = LangchainLLMWrapper(ChatGoogleGenerativeAI(model=a.model, google_api_key=key, temperature=0, max_retries=2), bypass_n=True)
        emb = LangchainEmbeddingsWrapper(GoogleGenerativeAIEmbeddings(model=a.embed_model, google_api_key=key))
        ds = EvaluationDataset.from_list([
            {'user_input': r['question'], 'response': r['answer'], 'retrieved_contexts': ctxs(r['context']), **({'reference': r['reference']} if with_reference else {})}
            for r in batch])
        df = evaluate(ds, metrics=metrics(), llm=llm, embeddings=emb,
                      run_config=RunConfig(timeout=240, max_workers=2, max_retries=3), show_progress=False).to_pandas()
        recs = json.loads(df.to_json(orient='records'))
        scored = sum(isinstance(v, (int, float)) for rec in recs for v in rec.values())
        if scored > best_scored:
            best, best_scored = recs, scored
        if scored >= len(recs) * n_metrics:
            break
        time.sleep(15)
    recs = best
    for r, rec in zip(batch, recs):
        done[r['id']] = {k: v for k, v in rec.items() if isinstance(v, (int, float)) or v is None}
    json.dump(done, open(partial, 'w'))
    time.sleep(a.pause)
    print(f'batch {i // a.batch + 1}/{-(-len(rows) // a.batch)} done', flush=True)

cols = sorted({k for v in done.values() for k in v})
vals = lambda c: [v[c] for v in done.values() if v.get(c) is not None and v[c] == v[c]]
summary = {c: {'mean': round(sum(vals(c)) / len(vals(c)), 3), 'scored': len(vals(c))} for c in cols if vals(c)}
json.dump({'model': a.model, 'embedModel': a.embed_model, 'withReference': with_reference, 'n': len(rows), 'summary': summary, 'rows': done}, open(a.out, 'w'), indent=1)
print(json.dumps(summary, indent=1))
