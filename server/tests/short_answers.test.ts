import assert from 'node:assert/strict';
import test from 'node:test';

import { AIMessage, HumanMessage } from '@langchain/core/messages';

import { parseFollowups } from '../src/agent/nodes/followup_node.js';
import { routerShortcut } from '../src/agent/nodes/router_shortcuts.js';
import { writtenText } from '../src/agent/nodes/refiner_node.js';
import { wantsDetail } from '../src/agent/query_hints.js';
import type { AgentState } from '../src/agent/state.js';
import { dropRepeats, trimToComplete } from '../src/agent/text_clean.js';
import { semanticLookup } from '../src/service/answer_cache.js';

const turn = (text: string, followups: string[]) => ({ messages: [new HumanMessage('What is gout?'), new AIMessage('A joint disease.'), new HumanMessage(text)], followups, followupTopics: ['Gout'] }) as unknown as AgentState;

test('a typed yes accepts the pending offer; without one, or for "ok", it stays small talk', () => {
  const offer = 'How is gout treated in detail?';
  assert.deepEqual(routerShortcut(turn('Yes please!', [offer])), { route: 'knowledge_base', query: offer, scopeTopics: ['Gout'] });
  assert.equal(routerShortcut(turn('yes', []))?.route, 'chitchat');
  assert.equal(routerShortcut(turn('ok', [offer]))?.route, 'chitchat');
});

test('a detail request never takes a semantic cache hit for the short question', async () => {
  const deps = { embed: async () => [1], search: async () => [{ score: 1, payload: { answer: 'short' } }] };
  assert.equal(wantsDetail('How is gout treated in detail?'), true);
  assert.equal(wantsDetail('How is gout treated?'), false);
  assert.equal(await semanticLookup('How is gout treated in detail?', 0, deps), null);
});

test('a detail offer survives the already-asked filter once, a different part too', () => {
  const offer = 'How is rheumatoid arthritis treated in detail?';
  assert.equal(parseFollowups(offer, 1, ['How is rheumatoid arthritis treated?']).length, 1);
  assert.equal(parseFollowups(offer, 1, [offer]).length, 0);
  assert.equal(parseFollowups('What causes rheumatoid arthritis in detail?', 1, [offer]).length, 1);
});

test('a capped generation is cut back to a complete sentence or bullet', () => {
  assert.equal(trimToComplete('Gout hurts. It often starts in the big'), 'Gout hurts.');
  assert.equal(trimToComplete('Signs:\n- pain\n- swelling\n- red'), 'Signs:\n- pain\n- swelling');
  assert.equal(trimToComplete('Steps:\n1. Rest.\n2. Take the'), 'Steps:\n1. Rest.');
  assert.equal(trimToComplete('See ![a](images/page_1.png) for the'), 'See ![a](images/page_1.png) for the');
});

test('a streamed answer that used every token is trimmed even without a finish reason', () => {
  const message = new AIMessage({ content: 'Gout hurts. It often starts in the', usage_metadata: { input_tokens: 1, output_tokens: 5, total_tokens: 6 } });
  assert.equal(writtenText(message, 5), 'Gout hurts.');
  assert.equal(writtenText(message, 50), 'Gout hurts. It often starts in the');
});

test('a paragraph the model says again is dropped, quoted or not', () => {
  const cyst = 'A ganglion is a small cyst filled with fluid.';
  assert.equal(dropRepeats(`${cyst}\n\nIt is common.\n\n> ${cyst}\n\n${cyst}`), `${cyst}\n\nIt is common.`);
});
