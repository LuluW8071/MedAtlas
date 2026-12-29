import assert from 'node:assert/strict';
import test from 'node:test';

import { analyzeQuery } from '../src/agent/query_hints.js';

const titles = ['Anemias', 'Iron Deficiency Anemia', 'Gout', 'Hypertension', 'Hypotension', 'Pain', 'Cancer', 'Leukemias, Acute'];

test('exact single title with no other subject is sure', () => {
  assert.equal(analyzeQuery('What are the symptoms of gout?', titles).sure, 'Gout');
  assert.equal(analyzeQuery('what is anemia', titles).sure, 'Anemias');
  assert.equal(analyzeQuery('causes of iron deficiency anemia', titles).sure, 'Iron Deficiency Anemia');
});

test('a guessed spelling never becomes a filter, and never beats an exact title', () => {
  assert.equal(analyzeQuery('symptoms of gaut', titles).sure, undefined);
  assert.equal(analyzeQuery('How is hypertension treated?', titles).sure, 'Hypertension');
});

test('comparisons, extra subjects and several questions are not sure', () => {
  assert.equal(analyzeQuery('anemia vs leukemia', titles).sure, undefined);
  assert.equal(analyzeQuery('treatments for back pain without surgery', titles).sure, undefined);
  assert.equal(analyzeQuery('what is gout? how is anemia treated?', titles).sure, undefined);
});

test('section words are found despite typos', () => {
  assert.deepEqual(analyzeQuery('sympotms of gout', titles).sections, ['symptoms']);
  assert.ok(analyzeQuery('tretment for gout', titles).sections.includes('treatment'));
  assert.ok(analyzeQuery('what is gout', titles).sections.includes('definition'));
  assert.deepEqual(analyzeQuery('hello there', titles).sections, []);
});

test('repairSpelling restores a mangled rare term but keeps a correctly spelled title word', async () => {
  const { repairSpelling } = await import('../src/agent/query_hints.js');
  const titles = ['Gastrectomy', 'Kidney Biopsy'];
  assert.equal(repairSpelling('tell me about gatrectomy', 'tell me about gastrectomy', titles), 'tell me about gastrectomy');
  assert.equal(repairSpelling('How is kidney biopsy diagnosed?', 'How is kidey Biopsy diagnosed?', titles), 'How is kidney biopsy diagnosed?');
  assert.equal(repairSpelling('who wrote Hamilet', 'who wrote Hamlet', []), 'who wrote Hamlet');
});
