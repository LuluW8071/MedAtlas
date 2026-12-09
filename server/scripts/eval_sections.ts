/** Context coverage of section expansion: does the text sent to the writer (top-5 hits expanded to whole sections) contain each ground-truth chunk? Run from server/: COHERE_API_KEY= bun scripts/eval_sections.ts [dataset] */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { env } from '../src/config/env.js';
import { qdrant } from '../src/service/clients/qdrant_client.js';
import { retrieveChunks } from '../src/service/retrieve.js';
import { expandToSections } from '../src/service/section.js';

const dataset = JSON.parse(await Bun.file(resolve(process.argv[2] ?? 'eval/gale_eval_v1.dataset.json')).text()) as { queries: Array<{ id: string; query: string; difficulty: string; chunkIds: string[] }> };
const probe = (text: string) => {
  const body = text.replace(/^# .*\n(## .*\n+)?/, '').replace(/\s+/g, ' ').trim();
  return body.slice(Math.floor(body.length / 2) - 60, Math.floor(body.length / 2) + 60);
};
const flat = (text: string) => text.replace(/\s+/g, ' ');

const wanted = [...new Set(dataset.queries.flatMap(query => query.chunkIds))];
const probes = new Map<string, string>();
for (let i = 0; i < wanted.length; i += 200) {
  for (const point of await qdrant.retrieve(env.qdrantCollection, { ids: wanted.slice(i, i + 200), with_payload: true, with_vector: false })) {
    probes.set(String(point.id), probe(String((point.payload as { text: string }).text)));
  }
}

const rows = [];
for (const query of dataset.queries) {
  const chunks = await retrieveChunks(query.query, env.topK);
  const context = (await expandToSections(chunks)).map(section => flat(section.text)).join('\n');
  const inChunks = new Set(chunks.map(chunk => chunk.id));
  const covered = query.chunkIds.filter(id => context.includes(probes.get(id)!));
  rows.push({
    id: query.id,
    difficulty: query.difficulty,
    chunkRecall: query.chunkIds.filter(id => inChunks.has(id)).length / query.chunkIds.length,
    sectionRecall: covered.length / query.chunkIds.length,
    chunkChars: chunks.reduce((sum, chunk) => sum + chunk.text.length, 0),
    sectionChars: context.length,
  });
}

const mean = (items: number[]) => items.reduce((a, b) => a + b, 0) / (items.length || 1);
const summarize = (items: typeof rows) => ({
  n: items.length,
  chunkRecallAt5: +mean(items.map(row => row.chunkRecall)).toFixed(3),
  sectionRecallAt5: +mean(items.map(row => row.sectionRecall)).toFixed(3),
  avgChunkChars: Math.round(mean(items.map(row => row.chunkChars))),
  avgSectionChars: Math.round(mean(items.map(row => row.sectionChars))),
});
const summary = { all: summarize(rows), ...Object.fromEntries(['easy', 'medium', 'hard', 'variational', 'combined'].map(d => [d, summarize(rows.filter(row => row.difficulty === d))])) };
writeFileSync(resolve('eval/gale_eval_v1.sections.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), topK: env.topK, summary, rows }, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 1));
process.exit(0);
