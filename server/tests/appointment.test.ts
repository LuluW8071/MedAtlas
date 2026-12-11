import assert from 'node:assert/strict';
import test from 'node:test';

import { bookAppointment, parseStartAt } from '../src/service/appointments.js';

test('local ISO time is read in the appointment timezone, offset and Z forms are kept as given', () => {
  assert.equal(parseStartAt('2026-10-05T10:00:00Z')?.toISOString(), '2026-10-05T10:00:00.000Z');
  assert.equal(parseStartAt('2026-10-05T10:00:00+05:45')?.toISOString(), '2026-10-05T04:15:00.000Z');
  // Default timezone Asia/Kathmandu is UTC+05:45.
  assert.equal(parseStartAt('2026-10-05T10:00')?.toISOString(), '2026-10-05T04:15:00.000Z');
});

test('anything that is not an ISO datetime is rejected, including relative words and invalid dates', () => {
  for (const value of ['tomorrow', 'next week 10am', '9:30 PM', '2026-10-05', '2026-02-31T10:00', '2026-10-05T25:00', '']) {
    assert.equal(parseStartAt(value), null, value);
  }
});

test('booking refuses a non-ISO start before touching the database', async () => {
  const result = await bookAppointment({ name: 'Sam Lee', email: 'sam@example.com', startAt: 'tomorrow afternoon' });
  assert.equal(result.ok, false);
});
