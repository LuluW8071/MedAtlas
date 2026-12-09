/** Re-point an eval dataset's ground-truth chunk ids at another chunking of the same corpus. A new chunk is relevant when it contains the evidence quote; otherwise when it holds most of the old chunk's text. Run from server/: SOURCE=medatlas_gemma_prefix QDRANT_COLLECTION=<new> bun scripts/eval_remap.ts eval/gale_eval_v1.dataset.json eval/gale_eval_v1.dataset.<name>.json */
import { readFileSync, writeFileSync } from 'node:fs';

import { env } from '../src/config/env.js';
import { qdrant, searchableText, type ChunkPayload } from '../src/service/clients/qdrant_client.js';

const [input, output] = process.argv.slice(2);
const source = process.env.SOURCE ?? 'medatlas_gemma_prefix';
const norm = (text: string) => searchableText(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const shingles = (text: string) => { const w = norm(text).split(' '); return new Set(w.slice(0, Math.max(0, w.length - 4)).map((_, i) => w.slice(i, i + 5).join(' '))); };

async function scrollAll(collection: string) {
  const out: Array<{ id: string; payload: ChunkPayload }> = [];
  let offset: string | number | undefined;
  do {
    const page = await qdrant.scroll(collection, { limit: 1000, offset, with_payload: true, with_vector: false });
    page.points.forEach(point => out.push({ id: String(point.id), payload: point.payload as ChunkPayload }));
    offset = page.next_page_offset as string | number | undefined;
  } while (offset !== undefined && offset !== null);
  return out;
}

async function main() {
  const dataset = JSON.parse(readFileSync(input, 'utf8'));
  const [old, fresh] = await Promise.all([scrollAll(source), scrollAll(env.qdrantCollection)]);
  const oldById = new Map(old.map(chunk => [chunk.id, chunk.payload]));
  const byTopic = new Map<string, Array<{ id: string; text: string; grams?: Set<string> }>>();
  for (const chunk of fresh) {
    const key = chunk.payload.topic.toLowerCase();
    byTopic.set(key, [...(byTopic.get(key) ?? []), { id: chunk.id, text: ` ${norm(chunk.payload.text)} ` }]);
  }

  const stats = { quote: 0, fallback: 0, none: 0, multi: 0 };
  for (const query of dataset.queries) {
    const mapped = new Set<string>();
    for (const chunkId of query.chunkIds as string[]) {
      const oldChunk = oldById.get(chunkId);
      if (!oldChunk) throw new Error(`old chunk ${chunkId} missing from ${source}`);
      const candidates = byTopic.get(oldChunk.topic.toLowerCase()) ?? [];
      const quotes = (query.evidence as Array<{ chunkId: string; quote: string }>).filter(item => item.chunkId === chunkId).map(item => ` ${norm(item.quote)} `);
      let found = candidates.filter(candidate => quotes.length > 0 && quotes.some(quote => candidate.text.includes(quote)));
      if (found.length) stats.quote += 1;
      else {
        const grams = shingles(oldChunk.text);
        const scored = candidates.map(candidate => {
          candidate.grams ??= shingles(candidate.text);
          let hit = 0;
          for (const gram of grams) if (candidate.grams.has(gram)) hit += 1;
          return { candidate, share: grams.size ? hit / grams.size : 0 };
        }).sort((a, b) => b.share - a.share);
        found = scored.filter(item => item.share >= 0.5).map(item => item.candidate);
        if (!found.length && scored[0]?.share > 0.2) found = [scored[0].candidate];
        stats[found.length ? 'fallback' : 'none'] += 1;
      }
      if (found.length > 1) stats.multi += 1;
      found.forEach(item => mapped.add(item.id));
    }
    query.chunkIds = [...mapped];
    query.evidence = query.evidence.flatMap((item: { chunkId: string; quote: string }) => [...mapped].map(chunkId => ({ ...item, chunkId })));
  }
  const before = dataset.queries.length;
  dataset.queries = dataset.queries.filter((query: { chunkIds: string[] }) => query.chunkIds.length > 0);
  dataset.collection = env.qdrantCollection;
  dataset.remap = { from: source, stats, droppedQueries: before - dataset.queries.length };
  writeFileSync(output, `${JSON.stringify(dataset, null, 2)}\n`);
  console.log(JSON.stringify({ output, queries: dataset.queries.length, ...dataset.remap }));
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
