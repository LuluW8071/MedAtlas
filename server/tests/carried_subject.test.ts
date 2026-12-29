import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carriedSubject } from '../src/agent/nodes/router_node.js';

test('a pointing word falls back to the topic cited by the last answer', () => {
  assert.equal(carriedSubject('how to treat this', [], ['Gout', 'Gout Drugs']), 'Gout');
  assert.equal(carriedSubject('how to treat this', ['Asthma'], ['Gout']), 'Asthma');
  assert.equal(carriedSubject('how is measles treated', [], ['Gout']), undefined);
  assert.equal(carriedSubject('how to treat this', []), undefined);
});
