import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stripStopWords } from '../src/service/strip_stopwords.js';

test('keeps negations, comparisons, quantifiers, modals, directions, numbers, quotes and names', () => {
  const text = 'The drug is not for all patients; it may help if taken before 5 mg of "the dose" at Mayo, more than `a b`.';
  const out = stripStopWords(text);
  for (const kept of ['not', 'all', 'may', 'if', 'before', '5', '"the dose"', 'Mayo', 'more', 'than', '`a b`', 'The']) assert.ok(out.includes(kept), kept);
  assert.ok(!/\bis\b|\bof\b|\bfor\b/.test(out.replace('"the dose"', '')));
});

test('leaves contractions and hyphenated words intact', () => {
  assert.equal(stripStopWords("doesn't a x-ray"), "doesn't x-ray");
});
