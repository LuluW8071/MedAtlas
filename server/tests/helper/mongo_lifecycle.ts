import { after, before } from 'node:test';

import { assertTestDatabase } from './test_env.js';

/**
 * Mongo-backed test files each drop their own database and close the shared client. Under `bun test` every file runs in
 * one process, so a later file would inherit the closed client; reconnecting first makes the file safe either way.
 * The throwaway database name comes from test_env.ts, and nothing is dropped unless that name is a test name.
 */
export function useMongo(cleanup?: () => Promise<void>) {
  before(async () => {
    assertTestDatabase();
    const { mongoClient } = await import('../../src/service/clients/mongo_client.js');
    await mongoClient.connect();
  });
  after(async () => {
    assertTestDatabase();
    const { getDb, mongoClient } = await import('../../src/service/clients/mongo_client.js');
    await cleanup?.();
    await getDb().dropDatabase();
    await mongoClient.close();
  });
}
