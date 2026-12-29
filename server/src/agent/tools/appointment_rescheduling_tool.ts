import { tool } from '@langchain/core/tools';
import { z } from 'zod';

import { rescheduleAppointment } from '../../service/appointments.js';
import { afterWrite, confirmationGate, toolContext } from './booking_context.js';

export const appointmentReschedulingTool = tool(
  async ({ email, startAt, appointmentId }, config) => {
    const missing = [
      !email?.trim() && 'email address',
      !startAt?.trim() && 'new appointment date and time',
    ].filter((value): value is string => Boolean(value));

    if (missing.length) {
      return JSON.stringify({
        ok: false,
        missingFields: missing,
        message: `Missing required information: ${missing.join(', ')}.`,
      });
    }

    const blocked = await confirmationGate(config, { action: 'reschedule', email: email!, startAt, appointmentId });
    if (blocked) return blocked;

    const result = await rescheduleAppointment(email!, startAt!, toolContext(config).userId, new Date(), appointmentId);
    await afterWrite(config, result.ok);
    return JSON.stringify(result);
  },
  {
    name: 'reschedule_appointment',
    description: 'Move one scheduled appointment to a new date and time. Identify it with find_appointments first, then confirm with ask_confirmation using the same details. Checks availability and keeps the original appointment if the change cannot be made.',
    schema: z.object({
      email: z.string().trim().min(1).describe('Email address used to book the appointment'),
      startAt: z.string().trim().min(1).describe('New start as ISO 8601 local time in the appointment timezone, YYYY-MM-DDTHH:mm. You interpret the user\'s wording; never pass words like "tomorrow".'),
      appointmentId: z.string().trim().optional().describe('Exact id from find_appointments'),
    }),
  },
);
