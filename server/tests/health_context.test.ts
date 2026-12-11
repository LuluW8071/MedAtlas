import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

import { useMongo } from './helper/mongo_lifecycle.js';

useMongo();

const key = randomBytes(32).toString('base64');
const otherKey = randomBytes(32).toString('base64');

test('encryption round trips, is bound to the owner, and fails with another key', async () => {
  const { decryptText, encryptText } = await import('../src/service/health_context.js');
  const box = encryptText('headache for three days', 'user-1|self', key);
  assert.equal(decryptText(box, 'user-1|self', key), 'headache for three days');
  assert.ok(!JSON.stringify(box).includes('headache'));
  assert.throws(() => decryptText(box, 'user-2|self', key));
  assert.throws(() => decryptText(box, 'user-1|self', otherKey));
  assert.throws(() => encryptText('x', 'a', undefined));
  assert.throws(() => encryptText('x', 'a', 'c2hvcnQ='));
});

test('notes are stored encrypted, kept per person and per account, and deletable', async () => {
  process.env.HEALTH_DATA_KEY = key;
  const { env } = await import('../src/config/env.js');
  (env as { healthDataKey?: string }).healthDataKey = key;
  const { saveNote, listNotes, updateNote, deleteNotes } = await import('../src/service/health_context.js');
  const { getDb } = await import('../src/service/clients/mongo_client.js');
  const a = `user-${randomUUID()}`, b = `user-${randomUUID()}`;

  const mine = await saveNote(a, 'self', 'symptom', 'dry cough since Monday');
  await saveNote(a, 'mother', 'complication', 'has type 2 diabetes');
  await saveNote(b, 'self', 'symptom', 'sore knee');

  const raw = await getDb().collection('health_context').find({ userId: a }).toArray();
  assert.ok(raw.every(row => !JSON.stringify(row).includes('cough') && !JSON.stringify(row).includes('diabetes')));

  assert.deepEqual((await listNotes(a, 'self')).map(n => n.text), ['dry cough since Monday']);
  assert.equal((await listNotes(a)).length, 2);
  assert.deepEqual((await listNotes(b)).map(n => n.text), ['sore knee']);

  assert.equal(await updateNote(b, mine.id, 'hacked'), false);
  assert.equal(await updateNote(a, mine.id, 'dry cough, better today'), true);
  assert.equal((await listNotes(a, 'self'))[0].text, 'dry cough, better today');

  assert.equal(await deleteNotes(b, { id: mine.id }), 0);
  assert.equal(await deleteNotes(a, { person: 'self' }), 1);
  assert.equal(await deleteNotes(a, {}), 1);
  assert.equal((await listNotes(a)).length, 0);
  assert.equal((await listNotes(b)).length, 1);
});

test('tools refuse without a signed-in account, whatever name or email the model passes', async () => {
  const { getHealthNotesTool, saveHealthNoteTool, deleteHealthNotesTool } = await import('../src/agent/tools/health_context_tools.js');
  const noAccount = { configurable: { thread_id: 't' } };
  const asked = JSON.parse(await getHealthNotesTool.invoke({ person: 'alice@example.com' }, noAccount) as string);
  assert.equal(asked.ok, false);
  assert.match(asked.message, /signed-in/);
  assert.equal(JSON.parse(await saveHealthNoteTool.invoke({ person: 'self', kind: 'symptom', text: 'cough' }, noAccount) as string).ok, false);
  assert.equal(JSON.parse(await deleteHealthNotesTool.invoke({}, noAccount) as string).ok, false);
});
