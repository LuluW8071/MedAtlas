import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import type Redis from 'ioredis';

import { closeRedisClient, getRedisClient } from '../src/service/clients/redis_client.js';
import {
  BOOKING_MEMORY_TTL_SECONDS, clearPending, confirmationProblem, readMemory, renderMemory, saveDetail, setPending,
} from '../src/service/booking_memory.js';

let redis: Redis | undefined;
before(async () => { redis = await getRedisClient().catch(() => undefined); });
const skip = process.env.SKIP_REDIS_TESTS ? 'Redis tests skipped' : false;
const threads: string[] = [];
const thread = () => { const id = `test-${randomUUID()}`; threads.push(id); return id; };

after(async () => {
  if (redis) await redis.del(...threads.map(id => `bkmem:${id}`));
  closeRedisClient();
});

test('details are stored per person and never mix', { skip }, async () => {
  const id = thread();
  await saveDetail(id, 'self', 'email', 'me@example.com');
  await saveDetail(id, 'Mother', 'email', 'mom@example.com');
  const memory = await readMemory(id);
  assert.equal(memory.people.self.email, 'me@example.com');
  assert.equal(memory.people.mother.email, 'mom@example.com');
  assert.match(renderMemory(memory), /mother \(currently discussing\)/);
});

test('a correction overwrites, reports the old value and clears a pending confirmation', { skip }, async () => {
  const id = thread();
  await saveDetail(id, 'self', 'startAt', '2026-12-20T15:00');
  await setPending(id, { action: 'book', person: 'self', email: 'a@b.co', startAt: '2026-12-20T15:00', askedAtHumanCount: 2 });
  const saved = await saveDetail(id, 'self', 'startAt', '2026-12-21T09:00');
  assert.equal(saved.previous, '2026-12-20T15:00');
  const memory = await readMemory(id);
  assert.equal(memory.people.self.startAt, '2026-12-21T09:00');
  assert.equal(memory.pending, undefined);
});

test('every write refreshes the one hour expiry; a missing key reads as empty', { skip }, async () => {
  const id = thread();
  await saveDetail(id, 'self', 'name', 'Sam Lee');
  const ttl = await redis!.ttl(`bkmem:${id}`);
  assert.ok(ttl > BOOKING_MEMORY_TTL_SECONDS - 5 && ttl <= BOOKING_MEMORY_TTL_SECONDS);
  await redis!.del(`bkmem:${id}`);
  assert.deepEqual((await readMemory(id)).people, {});
  assert.match(renderMemory(await readMemory(id)), /Nothing is known/);
});

test('clearPending removes only the confirmation', { skip }, async () => {
  const id = thread();
  await saveDetail(id, 'self', 'name', 'Sam');
  await setPending(id, { action: 'cancel', person: 'self', email: 'a@b.co', askedAtHumanCount: 1 });
  await clearPending(id);
  const memory = await readMemory(id);
  assert.equal(memory.pending, undefined);
  assert.equal(memory.people.self.name, 'Sam');
});

test('confirmation gate: needs an ask, identical details and a later user reply', () => {
  const pending = { action: 'book' as const, person: 'self', email: 'Sam@Example.com', startAt: '2026-12-20T15:00', askedAtHumanCount: 3 };
  const call = { action: 'book' as const, email: 'sam@example.com', startAt: '2026-12-20T15:00' };
  assert.match(confirmationProblem(undefined, call, 4, 'yes')!, /not been asked/);
  assert.match(confirmationProblem(pending, { ...call, startAt: '2026-12-20T16:00' }, 4, 'yes')!, /differ/);
  assert.match(confirmationProblem(pending, { ...call, action: 'cancel' }, 4, 'yes')!, /differ/);
  assert.match(confirmationProblem(pending, call, 3, 'yes')!, /not replied/);
  assert.equal(confirmationProblem(pending, call, 4, 'yes'), undefined);
});

test('only a clear yes runs a confirmed action', () => {
  const pending = { action: 'cancel' as const, person: 'self', email: 'a@b.co', askedAtHumanCount: 1 };
  const call = { action: 'cancel' as const, email: 'a@b.co' };
  for (const reply of ['yes', 'Yes please go ahead', 'ok confirm', 'sure, no problem']) assert.equal(confirmationProblem(pending, call, 2, reply), undefined, reply);
  for (const reply of ["no, don't cancel", 'what time was it?', 'not yet', 'yes but make it friday', '']) assert.ok(confirmationProblem(pending, call, 2, reply), reply);
});
