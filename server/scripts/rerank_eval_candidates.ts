/** Freeze the rerank eval inputs: a stratified dev / held-out split and the production hybrid top-15 candidates (with text) per query, so every prompt variant ranks identical candidates. Run from server/: QDRANT_COLLECTION=medatlas_gemma_960_ov50 EMBEDDING_DIMENSIONS=768 EMBEDDING_QUERY_PREFIX="task: search result | query: " bun scripts/rerank_eval_candidates.ts [--per-split 60] [--seed 7] */
import { readFileSync, writeFileSync } from 'node:fs';

import { env } from '../src/config/env.js';
import { embedQuery } from '../src/service/clients/embedding_client.js';
import { hybridSearch } from '../src/service/retrieve.js';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const perSplit = Number(flag('per-split', '60'));
let seed = Number(flag('seed', '7'));
const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

type Row = { id: string; query: string; difficulty: string; chunkIds: string[] };
const rows = (JSON.parse(readFileSync('eval/gale_eval_v1.dataset.960.json', 'utf8')) as { queries: Row[] }).queries;

// Stratify by difficulty, shuffle each stratum, then deal alternately to dev and held-out.
const byDifficulty = new Map<string, Row[]>();
for (const row of rows) byDifficulty.set(row.difficulty, [...(byDifficulty.get(row.difficulty) ?? []), row]);
const dev: Row[] = [];
const held: Row[] = [];
for (const group of byDifficulty.values()) {
  const shuffled = group.map(row => ({ row, key: random() })).sort((a, b) => a.key - b.key).map(item => item.row);
  const take = Math.round(perSplit * group.length / rows.length);
  dev.push(...shuffled.slice(0, take));
  held.push(...shuffled.slice(take, take * 2));
}

const queries = [];
for (const [split, list] of [['dev', dev], ['held', held]] as const) {
  for (const row of list) {
    const candidates = await hybridSearch(await embedQuery(row.query), row.query, env.retrieveTopK);
    queries.push({ id: row.id, split, query: row.query, difficulty: row.difficulty, relevant: row.chunkIds, candidates });
  }
}
writeFileSync('eval/rerank_eval.candidates.json', `${JSON.stringify({ collection: env.qdrantCollection, topK: env.retrieveTopK, queries }, null, 2)}\n`);
const withHit = queries.filter(q => q.candidates.some(c => q.relevant.includes(c.id)));
console.log({ dev: dev.length, held: held.length, queriesWithRelevantInCandidates: withHit.length });
process.exit(0);
