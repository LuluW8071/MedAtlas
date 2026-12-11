import { ObjectId, type Filter } from 'mongodb';
import { z } from 'zod';

import { env } from '../config/env.js';
import { getDb } from './clients/mongo_client.js';

interface AppointmentDoc {
  _id: ObjectId;
  name: string;
  email: string;
  appointmentAt: number;
  durationMinutes: number;
  timezone: string;
  createdAt: number;
  status: 'scheduled' | 'cancelled';
  /** Logged-in account that made the booking; absent on older rows. */
  userId?: string;
  /** Who the booking is for within that account ("self", "mother"). */
  personKey?: string;
}

const appointments = () => getDb().collection<AppointmentDoc>('appointments');

const timezone = env.appointmentTimezone;
const appointmentDurationMs = 30 * 60 * 1000;
const minimumLeadTimeMs = 60 * 60 * 1000;
const openingHour = 6;
const closingHour = 23;

type DateParts = { year: number; month: number; day: number };
type WallTime = DateParts & { hour: number; minute: number };

export interface AppointmentInput {
  name: string;
  email: string;
  /** ISO 8601 start, see parseStartAt. */
  startAt: string;
  userId?: string;
  personKey?: string;
}

export interface AppointmentResult {
  ok: boolean;
  message: string;
  missingFields?: string[];
  appointmentAt?: string;
  appointmentEndsAt?: string;
  previousAppointmentAt?: string;
}

const emailSchema = z.string().trim().email().max(254);

function zonedParts(date: Date): DateParts & { hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function timezoneOffsetMs(date: Date): number {
  const parts = zonedParts(date);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - date.getTime();
}

function wallTimeToDate(value: WallTime): Date {
  const guess = new Date(Date.UTC(value.year, value.month - 1, value.day, value.hour, value.minute));
  return new Date(guess.getTime() - timezoneOffsetMs(guess));
}

const isoWithOffset = z.string().datetime({ offset: true });
const isoLocal = z.string().datetime({ local: true });

/** The one storage format: ISO 8601 with Z or an offset, or a local wall time (YYYY-MM-DDTHH:mm) read in the appointment timezone. Natural language is interpreted by the model, never here. */
export function parseStartAt(value: string): Date | null {
  const text = value.trim();
  if (isoWithOffset.safeParse(text).success) return new Date(text);
  if (!isoLocal.safeParse(text).success) return null;
  const [date, time] = text.split('T');
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return wallTimeToDate({ year, month, day, hour, minute });
}

function displayDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(date);
}

function normalizedEmail(value: string): string | null {
  const parsed = emailSchema.safeParse(value);
  return parsed.success ? parsed.data.toLowerCase() : null;
}

function validateSlot(startAt: string, now: Date): { appointment?: Date; error?: string } {
  const appointment = parseStartAt(startAt);
  if (!appointment) return { error: 'Invalid appointment date or time. A full date and time is required.' };

  const local = zonedParts(appointment);
  if (local.hour < openingHour || local.hour > closingHour || (local.hour === closingHour && local.minute > 0)) {
    return { error: 'Appointments are available from 6:00 AM through 11:00 PM.' };
  }
  if (appointment.getTime() < now.getTime() + minimumLeadTimeMs) {
    return { error: 'Appointment must start at least one hour from now.' };
  }
  return { appointment };
}

function overlappingAppointment(start: number, end: number, excludeId?: ObjectId): Filter<AppointmentDoc> {
  return {
    status: 'scheduled',
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    appointmentAt: { $lt: end },
    $expr: { $gt: [{ $add: ['$appointmentAt', { $multiply: ['$durationMinutes', 60_000] }] }, start] },
  };
}

/** Scheduled appointments for an email, as the model needs them to pick one. */
export async function listScheduled(emailInput: string): Promise<{ ok: boolean; message: string; appointments: Array<{ id: string; name: string; startsAt: string; when: string }> }> {
  const email = normalizedEmail(emailInput);
  if (!email) return { ok: false, message: 'A valid email address is required.', appointments: [] };
  const rows = await appointments().find({ status: 'scheduled', email }).sort({ appointmentAt: 1 }).limit(10).toArray();
  return {
    ok: true,
    message: rows.length ? `${rows.length} scheduled appointment(s) found.` : 'No scheduled appointment was found for that email address.',
    appointments: rows.map(row => ({ id: row._id.toHexString(), name: row.name, startsAt: new Date(row.appointmentAt).toISOString(), when: displayDate(new Date(row.appointmentAt)) })),
  };
}

/** The scheduled appointment to change: the one with that id, or the only one for the email; otherwise the user-facing reason. */
async function scheduledFor(email: string, appointmentId?: string): Promise<{ appointment?: AppointmentDoc; error?: string }> {
  if (appointmentId) {
    if (!ObjectId.isValid(appointmentId)) return { error: 'That appointment could not be found.' };
    const match = await appointments().findOne({ _id: new ObjectId(appointmentId), status: 'scheduled', email });
    return match ? { appointment: match } : { error: 'That appointment could not be found for this email address.' };
  }
  const matches = await appointments().find({ status: 'scheduled', email }).limit(2).toArray();
  if (matches.length === 0) return { error: 'No scheduled appointment was found for that email address.' };
  if (matches.length > 1) return { error: 'Multiple scheduled appointments match that email address. List them and ask the user which one.' };
  return { appointment: matches[0] };
}

export async function bookAppointment(input: AppointmentInput, now = new Date()): Promise<AppointmentResult> {
  const email = normalizedEmail(input.email);
  if (!email) return { ok: false, message: 'A valid email address is required.' };
  const validation = validateSlot(input.startAt, now);
  if (!validation.appointment) return { ok: false, message: validation.error! };
  const appointment = validation.appointment;

  const start = appointment.getTime();
  const end = start + appointmentDurationMs;
  // shortcut: check-then-insert is not atomic on standalone Mongo; two simultaneous bookings of one slot can both pass, move to a replica set transaction if that matters.
  if (await appointments().findOne(overlappingAppointment(start, end), { projection: { _id: 1 } })) {
    return { ok: false, message: 'That time overlaps an existing appointment.' };
  }
  await appointments().insertOne({
    name: input.name.trim(),
    email,
    appointmentAt: start,
    durationMinutes: 30,
    timezone,
    createdAt: now.getTime(),
    status: 'scheduled',
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.personKey ? { personKey: input.personKey } : {}),
  } as AppointmentDoc);

  return {
    ok: true,
    message: `Appointment booked for ${displayDate(appointment)} (${timezone}). Duration: 30 minutes.`,
    appointmentAt: appointment.toISOString(),
    appointmentEndsAt: new Date(end).toISOString(),
  };
}

export async function cancelAppointment(emailInput: string, appointmentId?: string): Promise<AppointmentResult> {
  const email = normalizedEmail(emailInput);
  if (!email) return { ok: false, message: 'A valid email address is required.' };

  const { appointment, error } = await scheduledFor(email, appointmentId);
  if (!appointment) return { ok: false, message: error! };

  const updated = await appointments().updateOne({ _id: appointment._id, status: 'scheduled' }, { $set: { status: 'cancelled' } });
  if (updated.modifiedCount !== 1) return { ok: false, message: 'The appointment could not be cancelled.' };

  const appointmentDate = new Date(appointment.appointmentAt);
  return {
    ok: true,
    message: `Appointment for ${displayDate(appointmentDate)} (${appointment.timezone}) has been cancelled.`,
    previousAppointmentAt: appointmentDate.toISOString(),
  };
}

export async function rescheduleAppointment(
  emailInput: string,
  startAt: string,
  now = new Date(),
  appointmentId?: string,
): Promise<AppointmentResult> {
  const email = normalizedEmail(emailInput);
  if (!email) return { ok: false, message: 'A valid email address is required.' };

  const found = await scheduledFor(email, appointmentId);
  if (!found.appointment) return { ok: false, message: found.error! };
  const appointment = found.appointment;

  const validation = validateSlot(startAt, now);
  if (!validation.appointment) return { ok: false, message: validation.error! };

  const nextAppointment = validation.appointment;
  const start = nextAppointment.getTime();
  const end = start + appointment.durationMinutes * 60 * 1000;
  if (await appointments().findOne(overlappingAppointment(start, end, appointment._id), { projection: { _id: 1 } })) {
    return { ok: false, message: 'The requested time overlaps an existing appointment. The original appointment remains scheduled.' };
  }

  const updated = await appointments().updateOne({ _id: appointment._id, status: 'scheduled' }, { $set: { appointmentAt: start } });
  if (updated.modifiedCount !== 1) return { ok: false, message: 'The appointment could not be rescheduled. The original appointment remains scheduled.' };

  const previousAppointment = new Date(appointment.appointmentAt);
  return {
    ok: true,
    message: `Appointment rescheduled from ${displayDate(previousAppointment)} to ${displayDate(nextAppointment)} (${appointment.timezone}). Duration: ${appointment.durationMinutes} minutes.`,
    previousAppointmentAt: previousAppointment.toISOString(),
    appointmentAt: nextAppointment.toISOString(),
    appointmentEndsAt: new Date(end).toISOString(),
  };
}
