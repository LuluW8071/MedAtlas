import { MongoClient } from 'mongodb';

import { env } from '../../config/env.js';

export const mongoClient = new MongoClient(env.mongoUri);

export function getDb() {
  return mongoClient.db(env.mongoDbName);
}
