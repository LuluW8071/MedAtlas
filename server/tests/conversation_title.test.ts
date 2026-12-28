import assert from 'node:assert/strict';
import { test } from 'node:test';

import { conversationTitle } from '../src/service/conversations_route.js';

const user = (content: string) => ({ role: 'user', content });

test('a chat is named after its first real question', () => {
  assert.equal(conversationTitle([user('hii'), { role: 'assistant', content: 'Hello!' }, user('How is gout treated?'), user('thanks')], 'thanks'), 'How is gout treated?');
  assert.equal(conversationTitle([user('hi')], 'hi'), 'hi');
  assert.equal(conversationTitle([], 'stored'), 'stored');
});
