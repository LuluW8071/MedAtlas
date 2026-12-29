import assert from 'node:assert/strict';
import test from 'node:test';

import { AIMessage, HumanMessage } from '@langchain/core/messages';

import { cannedReply } from '../src/agent/chitchat_replies.js';
import { isObviousChitchat } from '../src/agent/nodes/router_shortcuts.js';

const reply = (text: string, random = () => 0) => cannedReply([new HumanMessage(text)], random);

test('greetings, how are you, identity, capabilities, thanks and goodbyes get a canned reply', () => {
  for (const text of ['hi', 'hii', 'Hellooo!', 'hey hey', 'namaste', 'good morning', 'how are you?', 'who are you', 'what can you do', 'thanks', 'thank you!', 'bye', 'take care']) {
    assert.ok(reply(text), text);
  }
});

test('"hii" counts as small talk for the router shortcut too', () => {
  assert.equal(isObviousChitchat('hii'), true);
});

test('questions, mixed messages and bare acknowledgements are left to the LLM', () => {
  for (const text of ['hello, what causes anemia', 'who are you and what is gout', 'ok', 'no', 'what is hi', '']) {
    assert.equal(reply(text), null, text);
  }
});

test('the reply is picked at random from several variants', () => {
  assert.notEqual(reply('hi', () => 0), reply('hi', () => 0.99));
});

test('a reply to a clarifying question is never canned', () => {
  const messages = [new HumanMessage('is it serious?'), new AIMessage({ content: 'About what?', additional_kwargs: { clarification: true } }), new HumanMessage('thanks')];
  assert.equal(cannedReply(messages), null);
});

test('canned replies contain no em or en dashes', () => {
  for (const text of ['hi', 'how are you', 'who are you', 'what can you do', 'thanks', 'bye']) {
    for (const random of [0, 0.3, 0.6, 0.99]) assert.doesNotMatch(reply(text, () => random)!, /[–—]/);
  }
});
