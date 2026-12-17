import assert from 'node:assert/strict';
import test from 'node:test';

import { groupByTopic, parseDecision } from '../src/agent/nodes/clarify_node.js';

const chunk = (id: string, topic: string, score: number, text = 'body') => ({ id, score, text, topic, subheadings: [], parts: 1 });

test('parseDecision reads ANSWER numbers and ASK questions, ignores junk', () => {
  assert.deepEqual(parseDecision('ANSWER: 2, 1', 3), { action: 'answer', use: [2, 1] });
  assert.deepEqual(parseDecision('ANSWER: 9', 3), { action: 'answer', use: [1] });
  assert.deepEqual(parseDecision('ASK: Do you mean gout or arthritis?', 3), { action: 'ask', question: 'Do you mean gout or arthritis?' });
  assert.equal(parseDecision('hmm', 3), null);
});

test('groupByTopic merges chunks per topic, best match first, headings dropped from the excerpt', () => {
  const topics = groupByTopic([chunk('a', 'Gout', 1), chunk('b', 'Anemia', 3, '# Anemia\nlow iron'), chunk('c', 'Gout', 2)]);
  assert.deepEqual(topics.map(t => t.topic), ['Anemia', 'Gout']);
  assert.equal(topics[0].excerpt, 'low iron');
  assert.equal(topics[1].chunks.length, 2);
});
