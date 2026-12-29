import { after, before } from 'node:test';

import { assertTestDatabase } from './test_env.js';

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
