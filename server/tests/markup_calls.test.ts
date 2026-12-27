import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMarkupCalls } from '../src/agent/nodes/booking_node.js';

test('several <function> blocks in one reply become several tool calls', () => {
  const text = '<function name="save_booking_detail"><param name="person">self</param><param name="field">name</param><param name="value">Shashin Mhrzn</param></function> <function name="save_booking_detail"><param name="person">self</param><param name="field">email</param><param name="value">test@example.com</param></function>';
  const calls = parseMarkupCalls(text);
  assert.deepEqual(calls.map(call => [call.name, call.args]), [
    ['save_booking_detail', { person: 'self', field: 'name', value: 'Shashin Mhrzn' }],
    ['save_booking_detail', { person: 'self', field: 'email', value: 'test@example.com' }],
  ]);
  assert.notEqual(calls[0]!.id, calls[1]!.id);
});

test('the <ifm|tool_call> format still parses, with date and time joined into startAt', () => {
  const text = '<ifm|tool_call>book_appointment<ifm|arg_key>email</ifm|arg_key><ifm|arg_value>a@b.co</ifm|arg_value><ifm|arg_key>date</ifm|arg_key><ifm|arg_value>2026-12-30</ifm|arg_value><ifm|arg_key>time</ifm|arg_key><ifm|arg_value>14:00</ifm|arg_value>';
  assert.deepEqual(parseMarkupCalls(text).map(call => [call.name, call.args]), [['book_appointment', { email: 'a@b.co', startAt: '2026-12-30T14:00' }]]);
});

test('an unknown tool name yields no call', () => {
  assert.deepEqual(parseMarkupCalls('<function name="drop_database"><param name="x">1</param></function>'), []);
});
