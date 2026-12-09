/** Copy every chunk (same ids and payloads) from QDRANT_SOURCE into QDRANT_COLLECTION, re-embedding with EMBEDDING_URL. Run: QDRANT_SOURCE=medatlas QDRANT_COLLECTION=medatlas_gemma EMBEDDING_URL=http://127.0.0.1:8090 EMBEDDING_DIMENSIONS=768 bun scripts/reembed_collection.ts */
import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import { embedBatch } from '../src/service/clients/embedding_client.js';
import { qdrant, upsertChunks, type ChunkPayload } from '../src/service/clients/qdrant_client.js';

const source = process.env.QDRANT_SOURCE ?? 'medatlas';
if (source === env.qdrantCollection) throw new Error('Source and target collection must differ');
const BATCH = 4;

async function main() {
  const { exists } = await qdrant.collectionExists(env.qdrantCollection);
  const have = new Set<string>();
  if (exists) {
    let offset: string | number | undefined;
    do {
      const page = await qdrant.scroll(env.qdrantCollection, { limit: 1000, offset, with_payload: false, with_vector: false });
      page.points.forEach(point => have.add(String(point.id)));
      offset = page.next_page_offset as string | number | undefined;
    } while (offset !== undefined && offset !== null);
  }
  const total = (await qdrant.count(source, { exact: true })).count;
  logger.info({ source, target: env.qdrantCollection, total, already: have.size }, 'reembed start');

  let offset: string | number | undefined;
  let done = 0;
  const started = Date.now();
  do {
    const page = await qdrant.scroll(source, { limit: 64, offset, with_payload: true, with_vector: false });
    offset = page.next_page_offset as string | number | undefined;
    const todo = page.points.filter(point => !have.has(String(point.id)));
    for (let i = 0; i < todo.length; i += BATCH) {
      const group = todo.slice(i, i + BATCH);
      const payloads = group.map(point => point.payload as ChunkPayload);
      const vectors = await embedBatch(payloads.map(payload => payload.text));
      await upsertChunks(group.map((point, index) => ({ id: String(point.id), vector: vectors[index], payload: payloads[index] })));
    }
    done += page.points.length;
    logger.info({ done, total, secs: Math.round((Date.now() - started) / 1000) }, 'reembed progress');
  } while (offset !== undefined && offset !== null);
  logger.info({ target: env.qdrantCollection, count: (await qdrant.count(env.qdrantCollection, { exact: true })).count }, 'reembed done');
}

main().catch(error => { logger.error({ error }, 'reembed failed'); process.exit(1); });
