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

test('refiner prompts forbid Warning and Note labels in blockquotes', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) {
    const text = readFileSync(`src/agent/prompt/${dir}/refiner_node.md`, 'utf8');
    assert.doesNotMatch(text, /> \*\*(Warning|Note)/);
    assert.match(text, /never (write )?(the )?(a )?(labels )?.*"Note"/i);
  }
});

test('refiner prompts turn comma-heavy sentences into lists', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) assert.match(readFileSync(`src/agent/prompt/${dir}/refiner_node.md`, 'utf8'), /Comma rule[^\n]*bulleted list/);
});

test('refiner prompts give a brief intro for broad topic questions and only the asked part otherwise', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) {
    const text = readFileSync(`src/agent/prompt/${dir}/refiner_node.md`, 'utf8');
    assert.match(text, /brief intro only/);
    assert.match(text, /answer only that part/);
  }
});

test('stripLabels removes Note/Warning labels but keeps the sentence and the blockquote', async () => {
  const { stripLabels } = await import('../src/agent/text_clean.js');
  assert.equal(stripLabels('Intro.\n\n> **Note:** If bitten, seek care.'), 'Intro.\n\n> If bitten, seek care.');
  assert.equal(stripLabels('Note: If bitten, seek care.'), 'If bitten, seek care.');
  assert.equal(stripLabels('> **Warning**: stop now\n> Caution: wait'), '> stop now\n> wait');
  assert.equal(stripLabels('A note: keep it. Do take note: yes'), 'A note: keep it. Do take note: yes');
});

test('refiner prompts cap answer length', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync('src/agent/prompt/cloud/refiner_node.md', 'utf8'), /Length limit: default to about 70 words/);
  assert.match(readFileSync('src/agent/prompt/local/refiner_node.md', 'utf8'), /Length: judge it from the question/);
});

test('refiner prompts keep sympathy short and facts grounded', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) assert.match(readFileSync(`src/agent/prompt/${dir}/refiner_node.md`, 'utf8'), /without overdoing sympathy[\s\S]*Never invent/);
});

test('figures shown in an earlier answer are not repeated', async () => {
  const { dropSeenImages } = await import('../src/agent/text_clean.js');
  const earlier = ['Intro.\n![Rabies cycle](images/page_12.png)\nMore.'];
  assert.equal(dropSeenImages('Text.\n![Rabies cycle](images/12.png)\nTail.', earlier), 'Text.\nTail.');
  assert.equal(dropSeenImages('Text.\n![Other](images/page_9.png)\n', earlier), 'Text.\n![Other](images/page_9.png)\n');
});

test('bold lead-ins on paragraphs and bullets are removed, mid-sentence bold stays', async () => {
  const { stripLeadBold } = await import('../src/agent/text_clean.js');
  assert.equal(stripLeadBold('- **Calcium stones**: 80% of cases\n1. **Rest** and drink water\n**Gout** is painful.'), '- Calcium stones: 80% of cases\n1. Rest and drink water\nGout is painful.');
  assert.equal(stripLeadBold('Take **500 mg** twice a day.'), 'Take **500 mg** twice a day.');
});

test('leaked think tags are removed from answers', async () => {
  const { cleanAnswer } = await import('../src/agent/text_clean.js');
  assert.equal(cleanAnswer('</think>\n\nGout is painful.'), 'Gout is painful.');
  assert.equal(cleanAnswer('reasoning here</think>Answer.'), 'Answer.');
});

test('chitchat prompts describe what MedAtlas is', async () => {
  const { readFileSync } = await import('node:fs');
  for (const dir of ['cloud', 'local']) assert.match(readFileSync(`src/agent/prompt/${dir}/chitchat_node.md`, 'utf8'), /About MedAtlas[\s\S]*does not diagnose/);
});
