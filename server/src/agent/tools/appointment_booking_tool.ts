import { tool } from '@langchain/core/tools';
import { z } from 'zod';

import { bookAppointment } from '../../service/appointments.js';
import { personKey } from '../../service/booking_memory.js';
import { afterWrite, confirmationGate, toolContext } from './booking_context.js';

export const appointmentBookingTool = tool(
  async ({ name, email, startAt, person }, config) => {
    const missing = [
      !name && 'name',
      !email && 'email address',
      !startAt && 'appointment date and time',
    ].filter((value): value is string => Boolean(value));

    if (missing.length) {
      return JSON.stringify({
        ok: false,
        message: `Missing required information: ${missing.join(', ')}.`,
      });
    }

    const blocked = await confirmationGate(config, { action: 'book', email: email!, startAt });
    if (blocked) return blocked;

    const result = await bookAppointment({
      name: name!,
      email: email!,
      startAt: startAt!,
      userId: toolContext(config).userId,
      personKey: personKey(person),
    });
    await afterWrite(config, result.ok);
    return JSON.stringify(result);
  },
  {
    name: 'book_appointment',
    description:
      'Create a new MedAtlas appointment. Use only for a new booking, after all details are known and the user said yes to ask_confirmation with the same details.',
    schema: z.object({
      name: z.string().trim().min(1).describe('Patient full name'),
      email: z.string().trim().min(1).describe('Patient email address'),
      startAt: z.string().trim().min(1).describe('Start as ISO 8601 local time in the appointment timezone, YYYY-MM-DDTHH:mm. You interpret the user\'s wording; never pass words like "tomorrow".'),
      person: z.string().trim().optional().describe('Who it is for, a short label such as "self" or "mother"'),
    }),
  },
);
