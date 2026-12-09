import assert from 'node:assert/strict';
import test from 'node:test';

import { AIMessage, HumanMessage } from '@langchain/core/messages';

import { answerAlreadyGiven, isRepeatedQuestion } from '../src/agent/nodes/cache_nodes.js';
import { noDashes } from '../src/agent/text_clean.js';
import type { AgentState } from '../src/agent/state.js';

const stateOf = (...messages: Array<HumanMessage | AIMessage>) => ({ messages }) as unknown as AgentState;

test('noDashes swaps em and en dashes, token by token', () => {
  assert.equal(noDashes('Anemia — low iron'), 'Anemia - low iron');
  assert.equal(noDashes('2–4 doses'), '2-4 doses');
  assert.equal(['Anemia', ' —', ' low'].map(noDashes).join(''), 'Anemia - low');
});

test('a question asked earlier in the thread is a repeat, ignoring case and punctuation', () => {
  const state = stateOf(new HumanMessage('What is gout?'), new AIMessage('A joint disease.'), new HumanMessage('what is GOUT'));
  assert.equal(isRepeatedQuestion(state), true);
  assert.equal(isRepeatedQuestion(stateOf(new HumanMessage('What is gout?'))), false);
  assert.equal(isRepeatedQuestion(stateOf(new HumanMessage('What is gout?'), new AIMessage('x'), new HumanMessage('How is it treated?'))), false);
});

test('a cached answer already sent in this thread is detected', () => {
  const state = stateOf(new HumanMessage('q'), new AIMessage('Gout is a joint disease.'));
  assert.equal(answerAlreadyGiven(state, 'gout is a joint  disease!'), true);
  assert.equal(answerAlreadyGiven(state, 'Something else.'), false);
});

test('isUsableAnswer rejects empty text, raw JSON and code fences', async () => {
  const { isUsableAnswer } = await import('../src/agent/nodes/refiner_node.js');
  assert.equal(isUsableAnswer('Asthma is a chronic disease.'), true);
  assert.equal(isUsableAnswer('> **Note:** see a clinician'), true);
  assert.equal(isUsableAnswer('   '), false);
  assert.equal(isUsableAnswer('{"route":"admin"}'), false);
  assert.equal(isUsableAnswer('[1, 2]'), false);
  assert.equal(isUsableAnswer('```js\nalert(1)\n```'), false);
});
