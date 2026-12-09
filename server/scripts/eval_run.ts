/** Run the production retrieval pipeline over an eval dataset and write the full results JSON. Run from server/: bun scripts/eval_run.ts eval/gale_eval_v1.dataset.json [--out eval/results.json] [--delay 7000] [--mode dense]. --mode dense is embedding-only search, no BM25 and no rerank. Rerank runs when COHERE_API_KEY is set (or RERANKER=gemini with GEMINI_API_KEYS); set it empty for hybrid only. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { z } from 'zod';

import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import { embedQuery } from '../src/service/clients/embedding_client.js';
import { qdrant, type ChunkPayload } from '../src/service/clients/qdrant_client.js';
import { retrieveChunks } from '../src/service/retrieve.js';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? fallback : argv[index + 1];
};
const datasetPath = resolve(argv.find((arg, i) => !arg.startsWith('--') && !argv[i - 1]?.startsWith('--')) ?? 'eval/gale_eval_v1.dataset.json');
const denseOnly = flag('mode', 'hybrid') === 'dense';
const rerankOn = (env.reranker === 'gemini' ? env.geminiApiKeys.length > 0 : Boolean(env.cohereApiKey)) && !denseOnly;
const outFile = resolve(flag('out', `eval/gale_eval_v1.results.${denseOnly ? 'dense' : rerankOn ? `rerank-${env.reranker}` : 'hybrid'}.json`));
const delayMs = Number(flag('delay', rerankOn ? '7000' : '0'));
const difficulty = flag('difficulty', '');
const limit = Number(flag('limit', '0'));
const onlyFile = flag('only', '');
const KS = [1, 3, 5, 10, 15];
const MAX_K = Math.max(...KS);

/** Embedding-only search with the production dense settings (TurboQuant rescore), no BM25, no rerank. */
async function denseSearch(query: string) {
  const { points } = await qdrant.query(env.qdrantCollection, {
    query: await embedQuery(query),
    using: 'dense',
    limit: MAX_K,
    params: { quantization: { rescore: true, oversampling: 2 } },
    with_payload: true,
  });
  return points.map(point => {
    const payload = point.payload as ChunkPayload;
    return { id: String(point.id), score: point.score, text: payload.text, topic: payload.topic, subheadings: payload.subheadings, parts: payload.parts };
  });
}

const querySchema = z.object({
  id: z.string().min(1),
  query: z.string().min(5),
  difficulty: z.enum(['easy', 'medium', 'hard', 'variational', 'combined']),
  category: z.string().min(1),
  topic: z.string().min(1),
  docIds: z.array(z.string()).min(1),
  chunkIds: z.array(z.string().min(1)).min(1),
  pages: z.array(z.number().int()),
  answer: z.string().min(1),
  evidence: z.array(z.object({ chunkId: z.string(), quote: z.string() })),
  metadata: z.record(z.string(), z.unknown()),
});
const datasetSchema = z.object({
  schemaVersion: z.literal(1),
  datasetVersion: z.string(),
  createdAt: z.string(),
  collection: z.string(),
  queries: z.array(querySchema).min(1),
});

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const snippet = (text: string) => text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 400);

async function main() {
  const dataset = datasetSchema.parse(JSON.parse(readFileSync(datasetPath, 'utf8')));

  const ids = new Set<string>();
  const texts = new Set<string>();
  for (const query of dataset.queries) {
    if (ids.has(query.id)) throw new Error(`Duplicate query id ${query.id}`);
    if (texts.has(normalize(query.query))) throw new Error(`Duplicate query text: ${query.query}`);
    ids.add(query.id);
    texts.add(normalize(query.query));
  }

  if (difficulty) dataset.queries = dataset.queries.filter(query => query.difficulty === difficulty);
  if (onlyFile) { const only = new Set<string>(JSON.parse(readFileSync(onlyFile, 'utf8'))); dataset.queries = dataset.queries.filter(query => only.has(query.query)); }
  if (limit) dataset.queries = dataset.queries.slice(0, limit);
  const wanted = [...new Set(dataset.queries.flatMap(query => query.chunkIds))];
  const stored = new Map<string, { topic: string; subheadings: string[]; pageStart?: number; pageEnd?: number; text: string; document?: string }>();
  for (let i = 0; i < wanted.length; i += 200) {
    const points = await qdrant.retrieve(env.qdrantCollection, { ids: wanted.slice(i, i + 200), with_payload: true, with_vector: false });
    for (const point of points) stored.set(String(point.id), point.payload as never);
  }
  const missing = wanted.filter(id => !stored.has(id));
  if (missing.length) throw new Error(`${missing.length} ground-truth chunk ids are not in collection ${env.qdrantCollection}: ${missing.slice(0, 3).join(', ')}`);
  logger.info({ queries: dataset.queries.length, chunks: wanted.length, rerank: rerankOn }, 'dataset validated');

  const results = [];
  for (const [index, query] of dataset.queries.entries()) {
    const started = Date.now();
    const retrieved = denseOnly ? await denseSearch(query.query) : await retrieveChunks(query.query, MAX_K);
    const relevant = new Set(query.chunkIds);
    const ranked = retrieved.map((chunk, i) => ({
      rank: i + 1,
      chunkId: chunk.id,
      topic: chunk.topic,
      subheadings: chunk.subheadings,
      pageStart: (chunk as { pageStart?: number }).pageStart ?? null,
      score: chunk.score,
      relevant: relevant.has(chunk.id),
      snippet: snippet(chunk.text),
    }));
    const expected = query.chunkIds.map(chunkId => {
      const chunk = stored.get(chunkId)!;
      return {
        chunkId,
        topic: chunk.topic,
        subheadings: chunk.subheadings,
        pageStart: chunk.pageStart ?? null,
        pageEnd: chunk.pageEnd ?? null,
        rank: ranked.find(item => item.chunkId === chunkId)?.rank ?? 0,
        snippet: snippet(chunk.text),
      };
    });
    const firstRank = Math.min(...expected.map(item => item.rank || Infinity));
    const metrics = Object.fromEntries(KS.map(k => {
      const found = expected.filter(item => item.rank > 0 && item.rank <= k).length;
      return [k, { recall: found / expected.length, mrr: firstRank <= k ? 1 / firstRank : 0, hit: found > 0 }];
    }));
    results.push({
      ...query,
      docIds: query.docIds,
      expected,
      retrieved: ranked,
      firstRank: Number.isFinite(firstRank) ? firstRank : 0,
      metrics,
      status: expected.every(item => item.rank > 0) ? 'hit' : expected.some(item => item.rank > 0) ? 'partial' : 'miss',
      latencyMs: Date.now() - started,
    });
    if ((index + 1) % 25 === 0) logger.info({ done: index + 1, of: dataset.queries.length }, 'progress');
    if (delayMs) await new Promise(resolveDelay => setTimeout(resolveDelay, delayMs));
  }

  const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
  const summary = Object.fromEntries(KS.map(k => [k, { recall: mean(results.map(r => r.metrics[k].recall)), mrr: mean(results.map(r => r.metrics[k].mrr)), hitRate: mean(results.map(r => (r.metrics[k].hit ? 1 : 0))) }]));

  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, `${JSON.stringify({
    schemaVersion: 1,
    kind: 'retrieval-eval-results',
    datasetVersion: dataset.datasetVersion,
    generatedAt: new Date().toISOString(),
    config: { collection: env.qdrantCollection, pipeline: denseOnly ? 'dense (embedding only)' : rerankOn ? `hybrid(dense+bm25, rrf)+${env.reranker}-rerank` : 'hybrid(dense+bm25, rrf)', rerank: rerankOn, ks: KS, topK: MAX_K, embeddingModel: env.embeddingModel ?? 'local' },
    summary,
    queries: results,
  }, null, 2)}\n`);
  logger.info({ out: outFile, summary }, 'results written');
}

main().catch(error => { logger.error({ err: error }, 'eval failed'); process.exitCode = 1; });
