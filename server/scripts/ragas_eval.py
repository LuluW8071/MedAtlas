"""RAGAS eval with Gemini as judge over generation_eval results. Run from server/:
uv run --with ragas --with langchain-google-genai python scripts/ragas_eval.py --in <generation_eval.json> --out <ragas.json> [--limit N]
Needs GEMINI_API_KEYS in .env. Metrics: faithfulness, context precision/recall (with reference), factual correctness."""
import argparse, asyncio, json, os, re, time
from ragas import EvaluationDataset, evaluate
from ragas.run_config import RunConfig
from ragas.llms import LangchainLLMWrapper
from ragas.metrics import Faithfulness, LLMContextPrecisionWithReference, LLMContextRecall, FactualCorrectness
from langchain_google_genai import ChatGoogleGenerativeAI

p = argparse.ArgumentParser(); p.add_argument('--in', dest='inp', required=True); p.add_argument('--out', required=True)
p.add_argument('--limit', type=int, default=0); p.add_argument('--model', default='gemini-3.5-flash-lite'); a = p.parse_args()
keys = next(l.split('=', 1)[1].strip().split(',') for l in open('.env') if l.startswith('GEMINI_API_KEYS='))
rows = json.load(open(a.inp))['rows']
rows = [r for r in rows if r.get('answer') and r.get('context')]
if a.limit: rows = rows[:a.limit]
# split the stored context into one string per retrieved chunk/section
def ctxs(c): return [s.strip() for s in re.split(r'\n(?=Source: )', c) if s.strip()]
partial = a.out + '.partial.json'  # checkpoint: finished batches are saved, a rerun skips them
done = json.load(open(partial)) if os.path.exists(partial) else {}
BATCH = 5
for i in range(0, len(rows), BATCH):
    batch = rows[i:i + BATCH]
    if all(any(v is not None for v in done.get(r['id'], {}).values()) for r in batch): continue  # redo batches that came back empty
    for attempt in range(len(keys)):  # rotate keys per batch; a key that returns nothing (daily quota) is skipped for the next one
        key = keys[(i // BATCH + attempt) % len(keys)]
        llm = LangchainLLMWrapper(ChatGoogleGenerativeAI(model=a.model, google_api_key=key, temperature=0, max_retries=2))
        ds = EvaluationDataset.from_list([{'user_input': r['question'], 'response': r['answer'], 'reference': r['reference'], 'retrieved_contexts': ctxs(r['context'])} for r in batch])
        df = evaluate(ds, metrics=[Faithfulness(), LLMContextPrecisionWithReference(), LLMContextRecall(), FactualCorrectness()], llm=llm,
                      run_config=RunConfig(timeout=240, max_workers=2, max_retries=3), show_progress=False).to_pandas()
        recs = json.loads(df.to_json(orient='records'))
        scored = sum(v is not None for rec in recs for v in rec.values() if isinstance(v, (int, float)) or v is None)
        if scored >= len(recs) * 2: break
        time.sleep(30)
    for r, rec in zip(batch, recs):
        done[r['id']] = {k: v for k, v in rec.items() if isinstance(v, (int, float)) or v is None}
    json.dump(done, open(partial, 'w'))
    time.sleep(20)  # free tier is 15 requests/min per key
    print(f'batch {i // BATCH + 1}/{-(-len(rows) // BATCH)} done', flush=True)
cols = sorted({k for v in done.values() for k in v})
vals = lambda c: [v[c] for v in done.values() if v.get(c) is not None and v[c] == v[c]]
summary = {c: {'mean': round(sum(vals(c)) / len(vals(c)), 3), 'scored': len(vals(c))} for c in cols if vals(c)}
json.dump({'model': a.model, 'n': len(rows), 'summary': summary, 'rows': done}, open(a.out, 'w'), indent=1)
print(json.dumps(summary, indent=1))
