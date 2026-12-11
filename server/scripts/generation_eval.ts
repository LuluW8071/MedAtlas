/** Generation-quality eval on saved retrieval results: reuses the stored hybrid+rerank top 5, expands to full sections like production, generates with the production writer prompt, then judges each answer with the app's chat model. Run from server/: bun scripts/generation_eval.ts [--results eval/gale_eval_v1.results.rerank-gemini.json] [--difficulty easy] [--limit 50] [--out eval/generation_eval.json] [--only-judge] [--contexts eval/generation_eval_v2.json: regenerate answers from the contexts saved in an earlier run, no Qdrant]. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { z } from 'zod';

import { formatRetrieval } from '../src/agent/citations.js';
import { messageText } from '../src/agent/message_text.js';
import { chatModel, generationModel } from '../src/agent/model.js';
import { buildRefinerPrompt } from '../src/agent/prompt/prompt_loader.js';
import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import { qdrant, type ChunkPayload } from '../src/service/clients/qdrant_client.js';
import type { RetrievedChunk } from '../src/service/retrieve.js';
import { expandToSections } from '../src/service/section.js';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const outFile = flag('out', 'eval/generation_eval.json');

const judgeSchema = z.object({
  conversational: z.number().min(1).max(5),
  polite: z.number().min(1).max(5),
  faithful: z.number().min(0).max(1),
  correct: z.number().min(0).max(1),
  relevant: z.number().min(0).max(1),
  notes: z.string().default(''),
});

const judgePrompt = (question: string, reference: string, context: string, answer: string) => `You are a strict evaluator of a medical-information chatbot answer. Score only what is written.

<question>${question}</question>
<reference_answer>${reference}</reference_answer>
<evidence>${context}</evidence>
<chatbot_answer>${answer}</chatbot_answer>

Return ONLY one JSON object, no prose:
{"conversational": 1-5, "polite": 1-5, "faithful": 0-1, "correct": 0-1, "relevant": 0-1, "notes": "one short sentence"}

- conversational: 5 = natural, flowing, speaks directly to the user like a helpful person; 1 = robotic, report-like, copied evidence, headings dumps.
- polite: 5 = warm, respectful, appropriately gentle; 1 = curt, cold or condescending. Not required to add greetings or filler.
- faithful: fraction of the answer's factual claims supported by the evidence (1 = all, 0 = none).
- correct: does the answer agree with the reference answer (1 = fully, 0.5 = partly, 0 = no or contradicts).
- relevant: does it directly answer the question (1 = yes, 0 = off-topic).`;

async function judge(prompt: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = messageText(await chatModel.invoke([{ role: 'user', content: prompt }], { tags: ['langsmith:nostream'] }));
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    let parsed;
    try { const raw = json ? JSON.parse(json) : undefined;
      parsed = raw ? judgeSchema.safeParse({ ...raw, faithful: raw.faithful ?? raw.faithfulness }) : undefined; } catch { parsed = undefined; }
    if (parsed?.success) return parsed.data;
    logger.warn({ attempt, raw: text.slice(0, 300) }, 'judge output not usable');
  }
  return undefined;
}

type Row = { id: string; question: string; reference: string; answer: string; context: string; sections: number; judge?: z.infer<typeof judgeSchema> };

async function generate(): Promise<Row[]> {
  const reuse = flag('contexts', '');
  if (reuse) {
    const saved = (JSON.parse(readFileSync(reuse, 'utf8')) as { rows: Row[] }).rows.slice(0, Number(flag('limit', '50')));
    const rows: Row[] = [];
    for (const item of saved) {
      const response = await generationModel.invoke([
        { role: 'system', content: await buildRefinerPrompt(item.context, item.question) },
        { role: 'user', content: item.question },
      ]);
      rows.push({ id: item.id, question: item.question, reference: item.reference, answer: messageText(response), context: item.context, sections: item.sections });
    }
    return rows;
  }
  const results = JSON.parse(readFileSync(flag('results', 'eval/gale_eval_v1.results.rerank-gemini.json'), 'utf8')) as {
    queries: Array<{ id: string; query: string; difficulty: string; answer: string; retrieved: Array<{ chunkId: string }> }>;
  };
  const queries = results.queries.filter(item => item.difficulty === flag('difficulty', 'easy')).slice(0, Number(flag('limit', '50')));
  const rows: Row[] = [];
  for (const [index, item] of queries.entries()) {
    const ids = item.retrieved.slice(0, env.topK).map(chunk => chunk.chunkId);
    const points = await qdrant.retrieve(env.qdrantCollection, { ids, with_payload: true, with_vector: false });
    const byId = new Map(points.map(point => [String(point.id), point.payload as unknown as ChunkPayload]));
    const chunks: RetrievedChunk[] = ids.flatMap(id => {
      const payload = byId.get(id);
      return payload ? [{ id, score: 0, text: payload.text, topic: payload.topic, subheadings: payload.subheadings, parts: payload.parts }] : [];
    });
    const sections = await expandToSections(chunks);
    const context = formatRetrieval(sections);
    const response = await generationModel.invoke([
      { role: 'system', content: await buildRefinerPrompt(context, item.query) },
      { role: 'user', content: item.query },
    ]);
    rows.push({ id: item.id, question: item.query, reference: item.answer, answer: messageText(response), context, sections: sections.length });
    if ((index + 1) % 10 === 0) logger.info({ done: index + 1, of: queries.length }, 'generated');
  }
  return rows;
}

const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

async function main() {
  const rows: Row[] = argv.includes('--only-judge') && existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')).rows : await generate();
  for (const [index, row] of rows.entries()) {
    row.judge ??= await judge(judgePrompt(row.question, row.reference, row.context, row.answer));
    if ((index + 1) % 10 === 0) logger.info({ done: index + 1, of: rows.length }, 'judged');
  }
  const judged = rows.filter((row): row is Row & { judge: NonNullable<Row['judge']> } => Boolean(row.judge));
  const rule = (test: (answer: string) => boolean) => mean(rows.map(row => test(row.answer) ? 1 : 0));
  const summary = {
    n: rows.length,
    judged: judged.length,
    conversational: mean(judged.map(row => row.judge.conversational)),
    polite: mean(judged.map(row => row.judge.polite)),
    faithful: mean(judged.map(row => row.judge.faithful)),
    correct: mean(judged.map(row => row.judge.correct)),
    relevant: mean(judged.map(row => row.judge.relevant)),
    avgWords: mean(rows.map(row => row.answer.split(/\s+/).length)),
    endsWithQuestion: rule(answer => /\?\s*$/.test(answer.trim())),
    hasHeadings: rule(answer => /^#{1,6}\s/m.test(answer)),
    hasImage: rule(answer => /!\[[^\]]*\]\([^)]*\)/.test(answer)),
    hasEmDash: rule(answer => /[\u2013\u2014]/.test(answer)),
    hasList: rule(answer => /^\s*(?:[-*]|\d+\.)\s/m.test(answer)),
    hasBold: rule(answer => /\*\*[^*]+\*\*/.test(answer)),
    hasNoteOrWarning: rule(answer => /^>\s*\*\*(?:Note|Warning)/m.test(answer)),
    mentionsSources: rule(answer => /\b(sources?|according to the (?:evidence|context))\b/i.test(answer)),
  };
  writeFileSync(outFile, `${JSON.stringify({ generatedAt: new Date().toISOString(), summary, rows }, null, 2)}\n`);
  logger.info({ out: outFile, summary }, 'generation eval written');
}

main().catch(error => { logger.error({ err: error }, 'generation eval failed'); process.exitCode = 1; });
