import assert from 'node:assert/strict';
import test from 'node:test';

import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';

import { hasPendingClarification, isBookingFollowUp, isObviousChitchat, routerShortcut } from '../src/agent/nodes/router_shortcuts.js';
import { routeAfterProbe } from '../src/agent/nodes/truncate_history_node.js';
import { newUserTurnsSince } from '../src/agent/nodes/summarize_history.js';
import type { AgentState } from '../src/agent/state.js';

const state = (messages: AgentState['messages'], followups: string[] = []) => ({ messages, followups }) as AgentState;

test('whole-message greetings, thanks and acknowledgements are chitchat', () => {
  for (const text of ['hi', 'Hello!', 'hey hello', 'thank you', 'Thanks.', 'good morning', 'ok', 'no', 'who are you?']) {
    assert.equal(isObviousChitchat(text), true, text);
  }
});

test('a greeting followed by a real question is not chitchat', () => {
  for (const text of ['hello, what causes anemia', 'ok what about the treatment', 'thanks but is it serious', '', '   ']) {
    assert.equal(isObviousChitchat(text), false, text);
  }
});

test('an exact follow-up click skips the router LLM and goes to retrieval', () => {
  const followup = 'What causes strep throat?';
  const shortcut = routerShortcut(state([new HumanMessage('hi'), new AIMessage('Hello'), new HumanMessage(followup)], [followup]));
  assert.deepEqual(shortcut, { route: 'knowledge_base', query: followup, scopeTopics: [] });
  const scoped = routerShortcut({ ...state([new HumanMessage('hi'), new AIMessage('Hello'), new HumanMessage(followup)], [followup]), followupTopics: ['Strep Throat', 'Sore Throat'] } as AgentState);
  assert.deepEqual(scoped?.scopeTopics, ['Strep Throat', 'Sore Throat']);
});

test('an edited follow-up still goes to the router LLM', () => {
  assert.equal(routerShortcut(state([new HumanMessage('What causes strep throat in kids?')], ['What causes strep throat?'])), null);
});

test('a reply to a clarifying question defers to the router even when it looks like small talk', () => {
  const messages = [new HumanMessage('is it serious?'), new AIMessage({ content: 'About what?', additional_kwargs: { clarification: true } }), new HumanMessage('no')];
  assert.equal(hasPendingClarification(messages), true);
  assert.equal(routerShortcut(state(messages)), null);
  assert.equal(routerShortcut(state([new HumanMessage('no')]))?.route, 'chitchat');
});

test('only an over-budget transcript passes through truncate_history', () => {
  const small = { route: '', messages: [new HumanMessage('hi')] } as unknown as AgentState;
  const huge = { route: '', messages: [new HumanMessage('x'.repeat(40_000))] } as unknown as AgentState;
  assert.equal(routeAfterProbe(small), 'router');
  assert.equal(routeAfterProbe(huge), 'truncate_history');
  assert.equal(routeAfterProbe({ route: 'cache_hit', messages: [] } as unknown as AgentState), 'hit');
});

test('summary folds only user turns after the watermark', () => {
  const messages = ['q1', 'q2', 'q3'].flatMap((text, i) => [
    Object.assign(new HumanMessage(text), { id: `h${i}` }),
    Object.assign(new AIMessage(`a${i}`), { id: `a${i}` }),
  ]);
  assert.deepEqual(newUserTurnsSince(messages, '').map(t => t.text), ['q1', 'q2', 'q3']);
  assert.deepEqual(newUserTurnsSince(messages, 'h1').map(t => t.text), ['q3']);
});

test('a date or time change after an appointment turn routes to appointment', () => {
  const booked = new AIMessage('Your appointment is booked for 2026-12-09 at 14:00.');
  const text = 'ok can you change to day after tmrw same time pls';
  assert.equal(routerShortcut(state([booked, new HumanMessage(text)]))?.route, 'appointment');
  assert.equal(routerShortcut(state([new AIMessage('Anemia is low red cells.'), new HumanMessage(text)])), null);
  assert.equal(routerShortcut(state([booked, new HumanMessage('what causes anemia?')])), null);
});

test('a short statement after a turn that ran booking tools stays on appointment', () => {
  const call = { name: 'save_booking_detail', args: {}, id: 'c1', type: 'tool_call' as const };
  const turn = [new HumanMessage('Shashin, a@b.co'), new AIMessage({ content: '', tool_calls: [call] }), new ToolMessage({ tool_call_id: 'c1', content: '{"ok":true}' }), new AIMessage('Shall I book it?')];
  for (const text of ['yes', 'yes go ahead', 'can you save it again', 'book it again']) {
    assert.equal(routerShortcut(state([...turn, new HumanMessage(text)]))?.route, 'appointment', text);
  }
  for (const text of ['is it painful?', 'thanks', 'bye']) assert.notEqual(routerShortcut(state([...turn, new HumanMessage(text)]))?.route, 'appointment', text);
  assert.equal(isBookingFollowUp([new HumanMessage('hi'), new AIMessage('Hello'), new HumanMessage('yes')], 'yes'), false);
});
