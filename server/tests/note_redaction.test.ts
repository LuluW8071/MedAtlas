import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import { AIMessage, ToolMessage } from '@langchain/core/messages';
import type Redis from 'ioredis';

import { redactTurn } from '../src/agent/nodes/booking_node.js';
import { env } from '../src/config/env.js';
import { confirmationProblem, pendingNote, readMemory, renderMemory, setPending } from '../src/service/booking_memory.js';

const note = 'dry cough since Monday';

test('redacted turns keep no note text, including raw provider copies and read-back results', () => {
  const call = (id: string, name: string, args: Record<string, unknown>) => ({ id, name, args, type: 'tool_call' as const });
  const turn = redactTurn([
    new AIMessage({
      content: '',
      tool_calls: [call('1', 'ask_confirmation', { action: 'remember', email: 'self', startAt: note }), call('2', 'save_health_note', { text: note }), call('3', 'update_health_note', { id: 'n1', text: note })],
      additional_kwargs: { tool_calls: [{ id: '2', type: 'function', function: { name: 'save_health_note', arguments: JSON.stringify({ text: note }) } }] },
    }),
    new ToolMessage({ tool_call_id: '4', name: 'get_health_notes', content: JSON.stringify({ ok: true, notes: [{ id: 'n1', text: note }] }) }),
  ]);
  assert.ok(!JSON.stringify(turn).includes('cough'));
  assert.match(String(turn[1]!.content), /"id":"n1"/);
});

test('a pending note is stored as a digest and ciphertext, and still matches after a clear yes only', async () => {
  const previous = env.healthDataKey;
  (env as { healthDataKey?: string }).healthDataKey = randomBytes(32).toString('base64');
  const store = new Map<string, string>();
  const redis = { get: async (key: string) => store.get(key) ?? null, set: async (key: string, value: string) => { store.set(key, value); } } as unknown as Redis;
  try {
    await setPending('t', { action: 'remember', person: 'self', email: 'self', startAt: note, askedAtHumanCount: 1 }, redis);
    const memory = await readMemory('t', redis);
    assert.ok(![...store.values()].join().includes('cough'));
    assert.ok(!renderMemory({ ...memory, people: { self: {} } }).includes(memory.pending!.startAt!));
    assert.equal(pendingNote('t', memory.pending), note);
    const call = { action: 'remember' as const, email: 'self', startAt: note };
    assert.equal(confirmationProblem(memory.pending, call, 2, 'yes'), undefined);
    assert.ok(confirmationProblem(memory.pending, call, 2, 'no'));
    assert.match(confirmationProblem(memory.pending, { ...call, startAt: 'something else' }, 2, 'yes')!, /differ/);
  } finally {
    (env as { healthDataKey?: string }).healthDataKey = previous;
  }
});
