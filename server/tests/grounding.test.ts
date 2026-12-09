import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { END } from '@langchain/langgraph';

import { groundingNode, routeAfterGrounding } from '../src/agent/nodes/grounding_node.js';
import type { AgentState } from '../src/agent/state.js';
import { mutableEnv } from './helper/mutable_env.js';

const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

const citation = { id: 'c1', score: 1, text: 't', topic: 'Anthrax', subheadings: [], parts: 1 };
const stateOf = (overrides: Partial<AgentState> = {}) => ({
  messages: [new HumanMessage('How is anthrax treated?'), new AIMessage({ content: 'Take azithromycin for 3 days.', id: 'answer-1' })],
  retrievedContext: 'Anthrax is treated with penicillins.',
  refinedContext: 'Take azithromycin for 3 days.',
  citations: [citation],
  query: 'How is anthrax treated?',
  firstTurn: false,
  followups: ['x'],
  ...overrides,
}) as unknown as AgentState;

function mockDecision(probabilities: Record<string, number> | 'fail') {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (probabilities === 'fail') return new Response('{}', { status: 500 });
    return new Response(JSON.stringify({ answers: { grounded: { score: 0.1, probabilities } } }), { status: 200 });
  }) as typeof fetch;
  return () => calls;
}

test('an unsupported answer is withdrawn and replaces the stored message in place', async () => {
  mutableEnv.geminiApiKeys = ['grounding-key-1'];
  mockDecision({ 0: 0.9, 1: 0.08, 2: 0.02 });
  const result = await groundingNode(stateOf());
  assert.equal(result.grounding, 'not_supported');
  assert.match(result.retraction ?? '', /could not confirm/i);
  assert.equal(result.messages?.[0].id, 'answer-1');
  assert.equal(result.messages?.[0].content, result.retraction);
  assert.deepEqual(result.citations, []);
  assert.deepEqual(result.followups, []);
});

test('a failed check keeps the answer but leaves it unverified', async () => {
  mutableEnv.geminiApiKeys = ['grounding-key-2'];
  mockDecision('fail');
  const result = await groundingNode(stateOf());
  assert.deepEqual(result, { grounding: 'unverified' });
});

test('answers with no evidence or the tool-call marker skip the check', async () => {
  mutableEnv.geminiApiKeys = ['grounding-key-3'];
  const calls = mockDecision({ 0: 1 });
  assert.deepEqual(await groundingNode(stateOf({ citations: [] })), { grounding: '' });
  assert.deepEqual(await groundingNode(stateOf({ refinedContext: '<ifm|tool_call>x' })), { grounding: '' });
  assert.equal(calls(), 0);
});

test('a withdrawn answer ends the turn without follow-up suggestions', () => {
  assert.equal(routeAfterGrounding(stateOf({ grounding: 'not_supported' })), END);
  assert.equal(routeAfterGrounding(stateOf({ grounding: 'supported' })), 'followup');
  assert.equal(routeAfterGrounding(stateOf({ grounding: 'unverified' })), 'followup');
});
