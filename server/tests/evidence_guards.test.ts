import assert from 'node:assert/strict';
import test from 'node:test';

import { AIMessage, HumanMessage } from '@langchain/core/messages';

import { formatRetrieval } from '../src/agent/citations.js';
import { refinerNode } from '../src/agent/nodes/refiner_node.js';
import type { AgentState } from '../src/agent/state.js';
import type { RetrievedChunk } from '../src/service/retrieve.js';

const chunk = (id: string, text: string): RetrievedChunk => ({ id, score: 0.5, text, topic: 'Anthrax', subheadings: ['treatment'], parts: 1 });

test('formatRetrieval shows each figure once across sections', () => {
  const out = formatRetrieval([
    chunk('a', 'First.\n![Skin lesion](images/page_9_0.png)\nMore.'),
    chunk('b', 'Second.\n![Skin lesion](images/page_9_0.png)\n![Other](images/page_9_1.png)'),
  ]);
  assert.equal(out.match(/page_9_0\.png/g)?.length, 1);
  assert.equal(out.match(/page_9_1\.png/g)?.length, 1);
  assert.match(out, /Second\./);
});

test('formatRetrieval reports an empty result plainly', () => {
  assert.equal(formatRetrieval([]), 'No retrieved evidence is available.');
});

test('the writer is skipped when nothing passed retrieval', async () => {
  const state = { messages: [new HumanMessage('give me a recipe for pasta')], citations: [], retrievedContext: '', query: 'give me a recipe for pasta', guardrailNotice: '' } as unknown as AgentState;
  const result = await refinerNode(state);
  const message = result.messages[0] as AIMessage;
  assert.match(String(message.content), /could not find that in my medical references/i);
  assert.equal(result.refinedContext, message.content);
});
