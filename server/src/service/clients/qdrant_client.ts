import { QdrantClient } from '@qdrant/js-client-rest';

import { env } from '../../config/env.js';

export const qdrant = new QdrantClient({ url: env.qdrantUrl });

export interface ChunkPayload {
  text: string;
  topic: string;
  subheadings: string[];
  parts: number;
  [key: string]: unknown;
}

const IMAGE_LINK = /!\[[^\]]*\]\([^)]*\)/g;

export const searchableText = (text: string): string => text.replace(IMAGE_LINK, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

export const bm25 = (text: string) => ({ text: searchableText(text), model: 'qdrant/bm25' });

export const TURBO_QUANTIZATION = { turbo: { bits: 'bits4', memory: 'pinned' } } as const;

let ensured: Promise<void> | undefined;

export const resetEnsuredCollection = (): void => { ensured = undefined; };

export function ensureCollection(): Promise<void> {
  ensured ??= createCollectionIfMissing().catch(error => { ensured = undefined; throw error; });
  return ensured;
}

async function createCollectionIfMissing(): Promise<void> {
  const { exists } = await qdrant.collectionExists(env.qdrantCollection);

  if (!exists) {
    await qdrant.createCollection(env.qdrantCollection, {
      vectors: { dense: { size: env.embeddingDimensions, distance: 'Cosine' } },
      sparse_vectors: { bm25: { modifier: 'idf' } },
    quantization_config: TURBO_QUANTIZATION,
    });
  }

  await Promise.all(['topic', 'subheadings'].map(field_name =>
    qdrant.createPayloadIndex(env.qdrantCollection, { field_name, field_schema: 'keyword', wait: true })));
}

export async function existingIds(ids: string[]): Promise<Set<string>> {
  const points = await qdrant.retrieve(env.qdrantCollection, { ids, with_payload: false, with_vector: false });
  return new Set(points.map(point => String(point.id)));
}

export async function deleteStaleTopicChunks(topic: string, keepIds: string[]): Promise<void> {
  await qdrant.delete(env.qdrantCollection, {
    wait: true,
    filter: {
      must: [{ key: 'topic', match: { value: topic } }],
      must_not: [{ has_id: keepIds }],
    },
  });
}

export async function upsertChunks(records: Array<{ id: string; vector: number[]; payload: ChunkPayload }>) {
  await ensureCollection();
  await qdrant.upsert(env.qdrantCollection, {
    wait: true,
    points: records.map(({ id, vector, payload }) => ({
      id,
      vector: { dense: vector, bm25: bm25(payload.text) },
      payload,
    })),
  });
}
