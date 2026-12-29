import { tool } from '@langchain/core/tools';
import { z } from 'zod';

import { listScheduled } from '../../service/appointments.js';
import { NOTE_PLACEHOLDER, personKey, saveDetail, setPending } from '../../service/booking_memory.js';
import { toolContext } from './booking_context.js';

export const saveBookingDetailTool = tool(
  async ({ person, field, value }, config) => {
    const { threadId } = toolContext(config);
    if (!threadId) return JSON.stringify({ ok: false, message: 'No active chat.' });
    const saved = await saveDetail(threadId, person, field, value);
    return JSON.stringify({ ok: true, person: saved.person, field, previous: saved.previous ?? null, changed: saved.previous !== undefined && saved.previous !== value.trim() });
  },
  {
    name: 'save_booking_detail',
    description: 'Remember one booking detail the user just gave or corrected, for one person. Call it as soon as the user states a name, email or time, even when other details are missing. If it returns changed true, acknowledge the correction briefly. Use a different person label for each patient (for example "self", "mother").',
    schema: z.object({
      person: z.string().trim().min(1).describe('Who the booking is for, a short label such as "self" or "mother"'),
      field: z.enum(['name', 'email', 'startAt']),
      value: z.string().trim().min(1).describe('The value. For startAt use ISO 8601 local time YYYY-MM-DDTHH:mm.'),
    }),
  },
);

export const askConfirmationTool = tool(
  async ({ action, person, email, startAt, appointmentId }, config) => {
    const { threadId, humanCount } = toolContext(config);
    if (!threadId) return JSON.stringify({ ok: false, message: 'No active chat.' });
    if (action === 'remember' && startAt === NOTE_PLACEHOLDER) return JSON.stringify({ ok: false, message: 'Pass the note text itself, in the user\'s words.' });
    await setPending(threadId, { action, person: personKey(person), email, startAt, appointmentId, askedAtHumanCount: humanCount });
    return JSON.stringify({ ok: true, message: 'Now tell the user these exact details in one natural sentence and ask for a clear yes. Do not run the action yet.' });
  },
  {
    name: 'ask_confirmation',
    description: 'Call this before any booking, cancellation or reschedule, with the exact details you will use. Then ask the user to confirm in your reply. The action tool only works after the user answers yes to these same details.',
    schema: z.object({
      action: z.enum(['book', 'cancel', 'reschedule', 'remember', 'forget']),
      person: z.string().trim().min(1),
      email: z.string().trim().min(1),
      startAt: z.string().trim().optional().describe('New or requested start, ISO 8601 local time'),
      appointmentId: z.string().trim().optional().describe('Exact appointment id from find_appointments, for cancel or reschedule'),
    }),
  },
);

export const findAppointmentsTool = tool(
  async ({ email }, config) => JSON.stringify(await listScheduled(email, toolContext(config).userId)),
  {
    name: 'find_appointments',
    description: 'List the scheduled appointments for an email address, with ids. Use before cancelling or rescheduling so the exact booking is identified. If several come back, ask the user which one.',
    schema: z.object({ email: z.string().trim().min(1) }),
  },
);
