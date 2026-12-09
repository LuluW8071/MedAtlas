/** Chunk the Gale markdown with different options and embed it into a new Qdrant collection, without touching Redis topics or caches. Run from server/ with QDRANT_COLLECTION, EMBEDDING_URL, EMBEDDING_DIMENSIONS, EMBEDDING_MAX_TOKENS and the prefix vars set: bun scripts/build_variant.ts --max 960 --overlap 100 [--sections] */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import { processKnowledgeBase, splitOversizedChunk } from '../src/service/chunker.js';
import { countTokens, embedBatch } from '../src/service/clients/embedding_client.js';
import { qdrant, searchableText, upsertChunks } from '../src/service/clients/qdrant_client.js';
import { chunkId, getChunkMetadata } from '../src/service/ingest.js';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => { const i = argv.indexOf(`--${name}`); return i === -1 ? fallback : argv[i + 1]; };
const max = Number(flag('max', '960'));
const overlap = Number(flag('overlap', '100'));
const oneSectionPerChunk = argv.includes('--sections');
const BATCH = 4;
/** Gemma tokenizer measured ~4.5 chars per token on this corpus; slightly conservative. */
const estimate = (text: string) => Math.ceil(text.length / 4.3);

async function main() {
  if (env.qdrantCollection === 'medatlas') throw new Error('Refusing to write the production collection name');
  if ((await qdrant.collectionExists(env.qdrantCollection)).exists) throw new Error(`${env.qdrantCollection} already exists`);

  const markdown = readFileSync(resolve('../assets/extracted_full/content.md'), 'utf8');
  const rough = processKnowledgeBase(markdown, { maxChunkTokens: max, overlapTokens: overlap, length: estimate, mergeSections: !oneSectionPerChunk });

  // Exact cap with the embedder's own tokenizer: split, never truncate.
  const exact: number[] = new Array(rough.length);
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < rough.length) { const i = next++; exact[i] = await countTokens(searchableText(rough[i].content)); }
  }));
  const chunks = rough.flatMap((chunk, i) => splitOversizedChunk(chunk, max, exact[i])).map((chunk, index) => ({ ...chunk, index: index + 1 }));
  const sizes = exact.slice().sort((a, b) => a - b);
  logger.info({ rough: rough.length, final: chunks.length, resplit: chunks.length - rough.length, medianTokens: sizes[sizes.length >> 1], p95: sizes[Math.floor(sizes.length * 0.95)], maxTokens: sizes.at(-1), collection: env.qdrantCollection }, 'chunked');

  const started = Date.now();
  for (let i = 0; i < chunks.length; i += BATCH) {
    const group = chunks.slice(i, i + BATCH);
    const vectors = await embedBatch(group.map(chunk => chunk.content));
    await upsertChunks(group.map((chunk, j) => ({ id: chunkId(chunk), vector: vectors[j], payload: getChunkMetadata(chunk, () => ({})) })));
    if ((i / BATCH) % 100 === 0) logger.info({ done: i, of: chunks.length, secs: Math.round((Date.now() - started) / 1000) }, 'embedding');
  }
  logger.info({ count: (await qdrant.count(env.qdrantCollection, { exact: true })).count }, 'done');
}

main().then(() => process.exit(0), error => { logger.error({ err: error }, 'build failed'); process.exit(1); });
