import { randomUUID } from 'node:crypto';

import { env } from '../../src/config/env.js';

/**
 * Point every Mongo or Qdrant test at throwaway names. `env` is read once per process and `bun test` runs all files in one
 * process, so setting process.env is not enough: the names are pinned on the shared object itself, whichever file loads first.
 */
const id = randomUUID().slice(0, 8);
Object.assign(env, { mongoDbName: `medatlas_test_${id}`, qdrantCollection: `medatlas_test_${id}`, embeddingDimensions: 4 });
process.env.MONGODB_DB_NAME = env.mongoDbName;
process.env.QDRANT_COLLECTION = env.qdrantCollection;
process.env.EMBEDDING_DIMENSIONS = '4';

/** Last line of defence before a destructive call: never touch anything that is not a throwaway test name. */
export function assertTestDatabase(): void {
  if (!env.mongoDbName.startsWith('medatlas_test_') || !env.qdrantCollection.startsWith('medatlas_test_')) {
    throw new Error(`Refusing to run: tests must use throwaway names, got mongo "${env.mongoDbName}" and qdrant "${env.qdrantCollection}"`);
  }
}
