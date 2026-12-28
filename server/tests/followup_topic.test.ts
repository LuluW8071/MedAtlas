import assert from 'node:assert/strict';
import test from 'node:test';

import { citedTopics } from '../src/agent/nodes/followup_node.js';

test('the topics of the last answer are listed once each, in citation order', () => {
  assert.deepEqual(citedTopics([{ topic: 'Gout' }, { topic: 'Gout' }, { topic: 'Gout Drugs' }, { topic: 'Gout' }]), ['Gout', 'Gout Drugs']);
  assert.deepEqual(citedTopics([]), []);
});
