import { Pinecone } from '@pinecone-database/pinecone';
import { env } from '../../config/env.js';

export interface EmbeddingConfig {
  model: string;
  batchSize: number;
}

export function createPineconeClient(): Pinecone {
  const apiKey = env.pineconeApiKey;
  if (!apiKey) {
    throw new Error('PINECONE_API_KEY is required');
  }
  return new Pinecone({ apiKey });
}

export function getEmbeddingConfig(): EmbeddingConfig {
  const model = env.embeddingModel;
  const batchSize = env.maxBatchUpsert;

  if (!model) {
    throw new Error('EMBEDDING_MODEL is required');
  }

  return { model, batchSize };
}
