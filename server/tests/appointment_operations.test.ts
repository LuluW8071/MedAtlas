import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { useMongo } from './helper/mongo_lifecycle.js';

useMongo();

const owner = 'account-1';
async function rowsFor(email: string) {
  const { getDb } = await import('../src/service/clients/mongo_client.js');
  return getDb().collection<{ appointmentAt: number; status: string }>('appointments').find({ email: email.toLowerCase() }).toArray();
}

function futureDate(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function appointmentTime(): string {
  const hour = 6 + Math.floor(Math.random() * 17);
  const minute = Math.random() < 0.5 ? '00' : '30';
  return `${String(hour).padStart(2, '0')}:${minute}`;
}

function futureOffset(): number {
  return 7 + Math.floor(Math.random() * 40);
}

function startAt(offsetDays: number): string {
  return `${futureDate(offsetDays)}T${appointmentTime()}`;
}

function patientName(): string {
  return `Patient ${randomUUID().slice(0, 8)}`;
}

function email(): string {
  return `case-${randomUUID()}@${randomUUID().slice(0, 12)}.test`;
}

test('cancellation changes one matching scheduled appointment and is not repeatable', async () => {
  const { bookAppointment, cancelAppointment } = await import('../src/service/appointments.js');
  const patientEmail = email();
  const booking = await bookAppointment({ userId: owner,
    name: patientName(),
    email: patientEmail,
    startAt: startAt(futureOffset()),
  });
  assert.equal(booking.ok, true);

  const cancellation = await cancelAppointment(patientEmail.toUpperCase(), owner);
  assert.equal(cancellation.ok, true);
  const [stored] = await rowsFor(patientEmail);
  assert.equal(stored?.status, 'cancelled');

  const repeated = await cancelAppointment(patientEmail, owner);
  assert.equal(repeated.ok, false);
});

test('ambiguous email matches fail without changing appointments', async () => {
  const { bookAppointment, cancelAppointment, rescheduleAppointment } = await import('../src/service/appointments.js');
  const patientEmail = email();
  const original = [
    { startAt: startAt(futureOffset()) },
    { startAt: startAt(futureOffset() + 50) },
  ];
  for (const value of original) {
    assert.equal((await bookAppointment({ userId: owner, name: patientName(), email: patientEmail, ...value })).ok, true);
  }

  assert.equal((await cancelAppointment(patientEmail, owner)).ok, false);
  assert.equal((await rescheduleAppointment(patientEmail, startAt(futureOffset() + 100), owner)).ok, false);
  const matches = await rowsFor(patientEmail);
  assert.equal(matches.length, 2);
  assert.ok(matches.every(appointment => appointment.status === 'scheduled'));
});

test('rescheduling without a matching appointment does not create one', async () => {
  const { rescheduleAppointment } = await import('../src/service/appointments.js');
  const patientEmail = email();

  const result = await rescheduleAppointment(patientEmail, startAt(futureOffset()), owner);
  assert.equal(result.ok, false);
  assert.equal((await rowsFor(patientEmail)).length, 0);
});

test('unavailable reschedule preserves original appointment and creates no replacement', async () => {
  const { bookAppointment, rescheduleAppointment } = await import('../src/service/appointments.js');
  const patientEmail = email();
  const blockingEmail = email();
  const originalInput = {
    startAt: startAt(futureOffset()),
  };
  const target = { startAt: startAt(futureOffset() + 50) };
  const original = await bookAppointment({ userId: owner, name: patientName(), email: patientEmail, ...originalInput });
  const blocking = await bookAppointment({ userId: owner, name: patientName(), email: blockingEmail, ...target });
  assert.equal(original.ok, true);
  assert.equal(blocking.ok, true);

  const result = await rescheduleAppointment(patientEmail, target.startAt, owner);
  assert.equal(result.ok, false);

  const rows = await rowsFor(patientEmail);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.appointmentAt, Date.parse(original.appointmentAt!));
  assert.equal(rows[0]?.status, 'scheduled');
});

test('successful reschedule updates matching appointment in place', async () => {
  const { bookAppointment, rescheduleAppointment, parseStartAt } = await import('../src/service/appointments.js');
  const patientEmail = email();
  const original = await bookAppointment({ userId: owner,
    name: patientName(),
    email: patientEmail,
    startAt: startAt(futureOffset()),
  });
  assert.equal(original.ok, true);

  const newStart = startAt(futureOffset() + 50);
  const result = await rescheduleAppointment(patientEmail, newStart, owner);
  assert.equal(result.ok, true);
  assert.equal(result.previousAppointmentAt, original.appointmentAt);
  assert.equal(result.appointmentAt, parseStartAt(newStart)?.toISOString());

  const rows = await rowsFor(patientEmail);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.appointmentAt, Date.parse(result.appointmentAt!));
});

test('another account cannot see, cancel or move a booking by knowing the email', async () => {
  const { bookAppointment, cancelAppointment, listScheduled, rescheduleAppointment } = await import('../src/service/appointments.js');
  const patientEmail = email();
  assert.equal((await bookAppointment({ userId: owner, name: patientName(), email: patientEmail, startAt: startAt(futureOffset() + 200) })).ok, true);
  assert.equal((await listScheduled(patientEmail, 'account-2')).appointments.length, 0);
  assert.equal((await cancelAppointment(patientEmail, 'account-2')).ok, false);
  assert.equal((await rescheduleAppointment(patientEmail, startAt(futureOffset() + 300), undefined)).ok, false);
  assert.equal((await listScheduled(patientEmail, owner)).appointments.length, 1);
});
