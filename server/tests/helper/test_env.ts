import { randomUUID } from 'node:crypto';

import { env } from '../../src/config/env.js';

const id = randomUUID().slice(0, 8);
Object.assign(env, { mongoDbName: `medatlas_test_${id}`, qdrantCollection: `medatlas_test_${id}`, embeddingDimensions: 4 });
process.env.MONGODB_DB_NAME = env.mongoDbName;
process.env.QDRANT_COLLECTION = env.qdrantCollection;
process.env.EMBEDDING_DIMENSIONS = '4';

export function assertTestDatabase(): void {
  if (!env.mongoDbName.startsWith('medatlas_test_') || !env.qdrantCollection.startsWith('medatlas_test_')) {
    throw new Error(`Refusing to run: tests must use throwaway names, got mongo "${env.mongoDbName}" and qdrant "${env.qdrantCollection}"`);
  }
}
