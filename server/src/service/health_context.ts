import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { ObjectId } from 'mongodb';

import { env } from '../config/env.js';
import { getDb } from './clients/mongo_client.js';

export type NoteKind = 'symptom' | 'complication';

interface HealthDoc {
  _id: ObjectId;
  /** The authenticated account. Never a typed name or email. */
  userId: string;
  personKey: string;
  kind: NoteKind;
  iv: string;
  tag: string;
  data: string;
  consentAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface HealthNote { id: string; person: string; kind: NoteKind; text: string; updatedAt: string }

const notes = () => getDb().collection<HealthDoc>('health_context');

export const healthNotesEnabled = (key = env.healthDataKey) => Boolean(key) && Buffer.from(key!, 'base64').length === 32;

/** AES-256-GCM; the account and person are bound as authenticated data so a row cannot be replayed under another owner. */
export function encryptText(text: string, aad: string, key = env.healthDataKey) {
  if (!healthNotesEnabled(key)) throw new Error('HEALTH_DATA_KEY is not configured');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key!, 'base64'), iv);
  cipher.setAAD(Buffer.from(aad));
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

export function decryptText(box: { iv: string; tag: string; data: string }, aad: string, key = env.healthDataKey): string {
  if (!healthNotesEnabled(key)) throw new Error('HEALTH_DATA_KEY is not configured');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key!, 'base64'), Buffer.from(box.iv, 'base64'));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
}

const aadFor = (userId: string, person: string) => `${userId}|${person}`;
const toNote = (row: HealthDoc): HealthNote => ({ id: row._id.toHexString(), person: row.personKey, kind: row.kind, text: decryptText(row, aadFor(row.userId, row.personKey)), updatedAt: new Date(row.updatedAt).toISOString() });

export async function saveNote(userId: string, person: string, kind: NoteKind, text: string, now = Date.now()): Promise<HealthNote> {
  const box = encryptText(text.trim(), aadFor(userId, person));
  const row: HealthDoc = { _id: new ObjectId(), userId, personKey: person, kind, ...box, consentAt: now, createdAt: now, updatedAt: now };
  await notes().insertOne(row);
  return toNote(row);
}

export async function listNotes(userId: string, person?: string): Promise<HealthNote[]> {
  const rows = await notes().find({ userId, ...(person ? { personKey: person } : {}) }).sort({ createdAt: 1 }).limit(50).toArray();
  return rows.map(toNote);
}

export async function updateNote(userId: string, id: string, text: string, now = Date.now()): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const row = await notes().findOne({ _id: new ObjectId(id), userId });
  if (!row) return false;
  const box = encryptText(text.trim(), aadFor(userId, row.personKey));
  return (await notes().updateOne({ _id: row._id, userId }, { $set: { ...box, updatedAt: now } })).modifiedCount === 1;
}

/** One note by id, or everything for a person, or everything for the account. Returns how many were removed. */
export async function deleteNotes(userId: string, scope: { id?: string; person?: string }): Promise<number> {
  if (scope.id) return ObjectId.isValid(scope.id) ? (await notes().deleteOne({ _id: new ObjectId(scope.id), userId })).deletedCount : 0;
  return (await notes().deleteMany({ userId, ...(scope.person ? { personKey: scope.person } : {}) })).deletedCount;
}
