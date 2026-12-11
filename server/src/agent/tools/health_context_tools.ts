import { tool } from '@langchain/core/tools';
import { z } from 'zod';

import { deleteNotes, healthNotesEnabled, listNotes, saveNote, updateNote } from '../../service/health_context.js';
import { personKey } from '../../service/booking_memory.js';
import { afterWrite, confirmationGate, toolContext } from './booking_context.js';

const needSignIn = JSON.stringify({ ok: false, message: 'Saved health notes are only available to a signed-in account. A name or email typed in chat does not count.' });
const disabled = JSON.stringify({ ok: false, message: 'Saved health notes are not available right now. Nothing was stored.' });

/** Only the authenticated account id from the session ever reaches these functions; the model cannot choose whose notes to read. */
const accountOrNothing = (config: Parameters<typeof toolContext>[0]) => toolContext(config).userId;

export const saveHealthNoteTool = tool(
  async ({ person, kind, text }, config) => {
    const userId = accountOrNothing(config);
    if (!userId) return needSignIn;
    if (!healthNotesEnabled()) return disabled;
    const who = personKey(person);
    // Consent: the user was told what would be saved and said yes (ask_confirmation with action remember).
    const blocked = await confirmationGate(config, { action: 'remember', email: who, startAt: text });
    if (blocked) return blocked;
    const note = await saveNote(userId, who, kind, text);
    await afterWrite(config, true);
    return JSON.stringify({ ok: true, id: note.id, message: 'Saved. The user can ask to see or delete it at any time.' });
  },
  {
    name: 'save_health_note',
    description: 'Save a symptom or complication the user themselves stated, for one person. Only their own words, never a guess, never a diagnosis, never something you inferred. First tell the user exactly what will be remembered and that it is stored encrypted and can be deleted, call ask_confirmation with action "remember" (email = the person label, startAt = the exact note text), and wait for a clear yes.',
    schema: z.object({
      person: z.string().trim().min(1).describe('Who the note is about, such as "self" or "mother"'),
      kind: z.enum(['symptom', 'complication']),
      text: z.string().trim().min(1).max(500).describe('What the user said, restated briefly in plain words'),
    }),
  },
);

export const getHealthNotesTool = tool(
  async ({ person }, config) => {
    const userId = accountOrNothing(config);
    if (!userId) return needSignIn;
    if (!healthNotesEnabled()) return disabled;
    return JSON.stringify({ ok: true, notes: await listNotes(userId, person ? personKey(person) : undefined) });
  },
  {
    name: 'get_health_notes',
    description: 'Read the health notes saved for this signed-in account, optionally for one person. Use only when it helps the current reply or the user asks what is remembered. Never reveal notes of any other person or account.',
    schema: z.object({ person: z.string().trim().optional() }),
  },
);

export const updateHealthNoteTool = tool(
  async ({ id, text }, config) => {
    const userId = accountOrNothing(config);
    if (!userId) return needSignIn;
    if (!healthNotesEnabled()) return disabled;
    return JSON.stringify({ ok: await updateNote(userId, id, text), message: 'Updated if the note exists for this account.' });
  },
  {
    name: 'update_health_note',
    description: 'Change one saved note when the user corrects it. Get the id from get_health_notes. Only the user\'s own wording.',
    schema: z.object({ id: z.string().trim().min(1), text: z.string().trim().min(1).max(500) }),
  },
);

export const deleteHealthNotesTool = tool(
  async ({ id, person }, config) => {
    const userId = accountOrNothing(config);
    if (!userId) return needSignIn;
    if (!healthNotesEnabled()) return disabled;
    return JSON.stringify({ ok: true, removed: await deleteNotes(userId, { id, person: person ? personKey(person) : undefined }) });
  },
  {
    name: 'delete_health_notes',
    description: 'Delete saved health notes when the user asks to forget them: one note by id, everything about one person, or, with neither given, everything saved for the account. Run it as soon as the user clearly asks.',
    schema: z.object({ id: z.string().trim().optional(), person: z.string().trim().optional() }),
  },
);
