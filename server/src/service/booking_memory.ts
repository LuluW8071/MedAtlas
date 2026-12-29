import { createHmac } from 'node:crypto';

import type Redis from 'ioredis';

import { env } from '../config/env.js';

import { getRedisClient } from './clients/redis_client.js';
import { decryptText, encryptText, healthNotesEnabled } from './health_context.js';

export const NOTE_PLACEHOLDER = '[note text not kept]';
const noteDigest = (text: string) => createHmac('sha256', env.healthDataKey ?? '').update(text.trim()).digest('hex');
const pendingAad = (threadId: string) => `${threadId}|pending`;

export const BOOKING_MEMORY_TTL_SECONDS = 3600;

export type PersonField = 'name' | 'email' | 'startAt';
export interface PersonDetails { name?: string; email?: string; startAt?: string }

export interface PendingConfirmation {
  action: 'book' | 'cancel' | 'reschedule' | 'remember' | 'forget';
  person: string;
  email: string;
  startAt?: string;
  appointmentId?: string;
  sealedNote?: ReturnType<typeof encryptText>;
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

export async function writeMemory(threadId: string, memory: BookingMemory, redis?: Redis): Promise<void> {
  const client = redis ?? await getRedisClient();
  await client.set(key(threadId), JSON.stringify(memory), 'EX', BOOKING_MEMORY_TTL_SECONDS);
}

export async function touchMemory(threadId: string, redis?: Redis): Promise<void> {
  const client = redis ?? await getRedisClient();
  await client.expire(key(threadId), BOOKING_MEMORY_TTL_SECONDS);
}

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
  memory.pending = pending.action === 'remember' && pending.startAt
    ? { ...pending, startAt: noteDigest(pending.startAt), sealedNote: healthNotesEnabled() ? encryptText(pending.startAt.trim(), pendingAad(threadId)) : undefined }
    : pending;
  await writeMemory(threadId, memory, redis);
}

export async function clearPending(threadId: string, redis?: Redis): Promise<void> {
  const memory = await readMemory(threadId, redis);
  delete memory.pending;
  await writeMemory(threadId, memory, redis);
}

const YES = /\b(yes|yeah|yep|yup|sure|ok|okay|correct|confirm(ed)?|go ahead|please do|do it|proceed|sounds good|that'?s right|book it|cancel it|save it|delete it)\b/i;
const NO = /\b(no|nope|not|don'?t|do not|never|stop|wait|instead|but)\b/i;
export const isAffirmative = (reply: string) => YES.test(reply) && !NO.test(reply.replace(/\bno (problem|worries)\b/gi, ''));

export function pendingNote(threadId: string, pending: PendingConfirmation | undefined): string | undefined {
  if (!pending?.sealedNote) return undefined;
  try {
    return decryptText(pending.sealedNote, pendingAad(threadId));
  } catch {
    return undefined;
  }
}

export function confirmationProblem(
  pending: PendingConfirmation | undefined,
  call: { action: PendingConfirmation['action']; email: string; startAt?: string; appointmentId?: string },
  humanCount: number,
  reply: string,
): string | undefined {
  if (!pending) return 'The user has not been asked to confirm these details yet. Say the details in one natural sentence, call ask_confirmation, and wait for a clear yes.';
  const startAt = call.action === 'remember' && call.startAt ? noteDigest(call.startAt) : call.startAt;
  const same = pending.action === call.action
    && pending.email.toLowerCase() === call.email.trim().toLowerCase()
    && (pending.startAt ?? '') === (startAt ?? '')
    && (pending.appointmentId ?? '') === (call.appointmentId ?? '');
  if (!same) return 'These details differ from what the user was asked to confirm. Ask for confirmation again with the current details.';
  if (humanCount <= pending.askedAtHumanCount) return 'The user has not replied to the confirmation question yet. Wait for their answer.';
  if (!isAffirmative(reply)) return 'The user did not clearly say yes. Do not run it. Ask what they would like to change, or ask for a clear yes.';
  return undefined;
}

export function renderMemory(memory: BookingMemory): string {
  const people = Object.entries(memory.people);
  if (!people.length) return 'Nothing is known yet for this chat.';
  const lines = people.map(([person, d]) => `- ${person}${memory.active === person ? ' (currently discussing)' : ''}: name ${d.name ?? 'unknown'}, email ${d.email ?? 'unknown'}, start ${d.startAt ?? 'unknown'}`);
  const pending = memory.pending ? `\nAwaiting the user's yes or no for: ${memory.pending.action} for ${memory.pending.person}${memory.pending.startAt && memory.pending.action !== 'remember' ? ` at ${memory.pending.startAt}` : ''}.` : '';
  return lines.join('\n') + pending;
}
