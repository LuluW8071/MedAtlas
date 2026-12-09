import assert from 'node:assert/strict';
import test from 'node:test';

import { assertTestDatabase } from './helper/test_env.js';
import { env } from '../src/config/env.js';

test('Mongo and Qdrant tests are pinned to throwaway names, never the real databases', () => {
  assert.match(env.mongoDbName, /^medatlas_test_[0-9a-f]{8}$/);
  assert.match(env.qdrantCollection, /^medatlas_test_[0-9a-f]{8}$/);
  assert.notEqual(env.mongoDbName, 'medatlas');
  assert.doesNotThrow(assertTestDatabase);
});

test('the guard refuses a real database name', () => {
  const mutable = env as unknown as Record<string, string>;
  const original = mutable.mongoDbName;
  mutable.mongoDbName = 'medatlas';
  try {
    assert.throws(assertTestDatabase, /Refusing to run/);
  } finally {
    mutable.mongoDbName = original;
  }
});
