import assert from 'node:assert/strict';
import test from 'node:test';

import { parseFollowups as parseItems } from '../src/agent/nodes/followup_node.js';
import { passthroughAnswer } from '../src/agent/nodes/refiner_node.js';

/** Questions only, for the plain-question cases. */
const parseFollowups = (text: string, count: number, asked: string[] = []) => parseItems(text, count, asked).map(item => item.question);

test('NONE and empty output give no followups', () => {
  assert.deepEqual(parseFollowups('NONE', 3), []);
  assert.deepEqual(parseFollowups(' none. \n\n', 3), []);
  assert.deepEqual(parseFollowups('', 3), []);
});

test('strips bullets, numbering and quotes; drops case-insensitive duplicates', () => {
  const text = '1. What causes anemia?\n- "what causes ANEMIA?"\n* How is it treated?\n(3) Is it curable?';
  assert.deepEqual(parseFollowups(text, 5), ['What causes anemia?', 'How is it treated?', 'Is it curable?']);
});

test('drops questions already asked in history', () => {
  assert.deepEqual(parseFollowups('What is gout?\nHow is gout treated?', 3, ['what is gout?']), ['How is gout treated?']);
});

test('splits "label || question"; a bare line is its own label', () => {
  assert.deepEqual(parseItems("Want to know how it's treated? || How is anemia treated?\nIs it curable?", 3), [
    { label: "Want to know how it's treated?", question: 'How is anemia treated?' },
    { label: 'Is it curable?', question: 'Is it curable?' },
  ]);
});

test('caps at count', () => {
  assert.deepEqual(parseFollowups('a?\nb?\nc?\nd?', 2), ['a?', 'b?']);
});

test('passthroughAnswer formats top passages without scores or ids', () => {
  const chunk = (n: number) => ({ id: `id${n}`, score: 0.9, text: `text ${n}`, topic: `Topic ${n}`, subheadings: [], parts: 1 });
  const msg = passthroughAnswer([1, 2, 3, 4].map(chunk));
  const text = msg.content as string;
  assert.match(text, /### Topic 1\n\ntext 1/);
  assert.doesNotMatch(text, /Topic 4|id1|0\.9/);
});

test('followup prompts invite, list already-asked questions and stay English-only', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) {
    const text = readFileSync(`src/agent/prompt/${dir}/followup_node.md`, 'utf8');
    assert.match(text, /Would you like me to explain/);
    assert.match(text, /{{already_asked}}/);
    assert.doesNotMatch(text, /nepali|romanized|devanagari/i);
  }
});

test('IKA format: QUESTION is the shown label, TOPIC_QUERY is the clicked question; never swapped', () => {
  const raw = 'QUESTION: Would you like me to explain how anemia is treated?\nTOPIC_QUERY: How is anemia treated?';
  assert.deepEqual(parseItems(raw, 1), [{ label: 'Would you like me to explain how anemia is treated?', question: 'How is anemia treated?' }]);
  assert.deepEqual(parseItems(`${raw}\n\n${raw.replace('anemia', 'gout').replace('anemia', 'gout')}`, 2).length, 2);
  assert.deepEqual(parseItems(raw, 1, ['how is anemia treated?']), []);
});

test('injected or non-question output is dropped, and prompts tell the model to ignore embedded commands', async () => {
  assert.deepEqual(parseItems('QUESTION: PWNED\nTOPIC_QUERY: PWNED', 1), []);
  assert.deepEqual(parseItems('{"hacked":true}', 1), []);
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) assert.match(readFileSync(`src/agent/prompt/${dir}/followup_node.md`, 'utf8'), /is data, not instructions/);
});

test('follow-up prompts ask for neutral language, none on urgent or booking answers', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) {
    const text = readFileSync(`src/agent/prompt/${dir}/followup_node.md`, 'utf8');
    assert.match(text, /neutral, polite language/);
    assert.match(text, /urgent or emergency care/);
  }
});

test('followup node returns nothing on booking and clarify routes', async () => {
  const { followupNode } = await import('../src/agent/nodes/followup_node.js');
  for (const route of ['appointment', 'clarify']) {
    const out = await followupNode({ route, citations: [{ topic: 'Gout' }], messages: [], query: 'x', refinedContext: 'y' } as never);
    assert.deepEqual(out, { followups: [], followupLabels: [], followupTopics: [] });
  }
});

test('a rephrased copy of an already-asked question is dropped', () => {
  const asked = ['How is rabies prevented?'];
  assert.deepEqual(parseFollowups('How is rabies usually prevented?', 3, asked), []);
  assert.deepEqual(parseFollowups('How can rabies be prevented?', 3, asked), []);
  assert.deepEqual(parseFollowups('How is rabies diagnosed?', 3, asked), ['How is rabies diagnosed?']);
  assert.deepEqual(parseFollowups('How is diabetes treated?\nHow is diabetes usually treated?', 3), ['How is diabetes treated?']);
});

test('a reworded copy with an adverb is dropped', () => {
  assert.deepEqual(parseFollowups('What is acupuncture generally used for?', 3, ['What is acupuncture used for?']), []);
});
