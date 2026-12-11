import type Redis from 'ioredis';

import { getRedisClient } from './clients/redis_client.js';

/** Short-term booking memory, one JSON value per chat thread. Mongo stays the source of truth for appointments. */
export const BOOKING_MEMORY_TTL_SECONDS = 3600;

export type PersonField = 'name' | 'email' | 'startAt';
export interface PersonDetails { name?: string; email?: string; startAt?: string }

/** What the user was asked to confirm: a write only runs if its arguments equal this snapshot and the user has replied since. */
export interface PendingConfirmation {
  action: 'book' | 'cancel' | 'reschedule' | 'remember';
  person: string;
  email: string;
  startAt?: string;
  appointmentId?: string;
  /** Number of user messages in the thread when the question was asked. */
  askedAtHumanCount: number;
}

export interface BookingMemory {
  people: Record<string, PersonDetails>;
  active?: string;
  pending?: PendingConfirmation;
}

const key = (threadId: string) => `bkmem:${threadId}`;
export const personKey = (person: string | undefined) => (person?.trim().toLowerCase() || 'self').slice(0, 40);

export async function readMemory(threadId: string, redis?: Redis): Promise<BookingMemory> {
  const client = redis ?? await getRedisClient();
  const raw = await client.get(key(threadId));
  if (!raw) return { people: {} };
  try {
    return JSON.parse(raw) as BookingMemory;
  } catch {
    return { people: {} };
  }
}

/** Every write and every refresh restarts the one-hour clock. */
export async function writeMemory(threadId: string, memory: BookingMemory, redis?: Redis): Promise<void> {
  const client = redis ?? await getRedisClient();
  await client.set(key(threadId), JSON.stringify(memory), 'EX', BOOKING_MEMORY_TTL_SECONDS);
}

export async function touchMemory(threadId: string, redis?: Redis): Promise<void> {
  const client = redis ?? await getRedisClient();
  await client.expire(key(threadId), BOOKING_MEMORY_TTL_SECONDS);
}

/** Overwrites one field for one person and returns the value it replaced, so the reply can acknowledge a correction. Any change clears a pending confirmation. */
export async function saveDetail(
  threadId: string, person: string | undefined, field: PersonField, value: string, redis?: Redis,
): Promise<{ person: string; previous?: string }> {
  const memory = await readMemory(threadId, redis);
  const name = personKey(person);
  const details = memory.people[name] ?? {};
  const previous = details[field];
  memory.people[name] = { ...details, [field]: value.trim() };
  memory.active = name;
  if (previous !== value.trim()) delete memory.pending;
  await writeMemory(threadId, memory, redis);
  return { person: name, previous };
}

export async function setPending(threadId: string, pending: PendingConfirmation, redis?: Redis): Promise<void> {
  const memory = await readMemory(threadId, redis);
  memory.pending = pending;
  await writeMemory(threadId, memory, redis);
}

export async function clearPending(threadId: string, redis?: Redis): Promise<void> {
  const memory = await readMemory(threadId, redis);
  delete memory.pending;
  await writeMemory(threadId, memory, redis);
}

/** Whether a write call matches what the user was asked to confirm and a reply has arrived since. */
export function confirmationProblem(
  pending: PendingConfirmation | undefined,
  call: { action: PendingConfirmation['action']; email: string; startAt?: string; appointmentId?: string },
  humanCount: number,
): string | undefined {
  if (!pending) return 'The user has not been asked to confirm these details yet. Say the details in one natural sentence, call ask_confirmation, and wait for a clear yes.';
  const same = pending.action === call.action
    && pending.email.toLowerCase() === call.email.trim().toLowerCase()
    && (pending.startAt ?? '') === (call.startAt ?? '')
    && (pending.appointmentId ?? '') === (call.appointmentId ?? '');
  if (!same) return 'These details differ from what the user was asked to confirm. Ask for confirmation again with the current details.';
  if (humanCount <= pending.askedAtHumanCount) return 'The user has not replied to the confirmation question yet. Wait for their answer.';
  return undefined;
}

/** The block added to the booking prompt each turn so a known detail is never asked for again. */
export function renderMemory(memory: BookingMemory): string {
  const people = Object.entries(memory.people);
  if (!people.length) return 'Nothing is known yet for this chat.';
  const lines = people.map(([person, d]) => `- ${person}${memory.active === person ? ' (currently discussing)' : ''}: name ${d.name ?? 'unknown'}, email ${d.email ?? 'unknown'}, start ${d.startAt ?? 'unknown'}`);
  const pending = memory.pending ? `\nAwaiting the user's yes or no for: ${memory.pending.action} for ${memory.pending.person}${memory.pending.startAt ? ` at ${memory.pending.startAt}` : ''}.` : '';
  return lines.join('\n') + pending;
}
