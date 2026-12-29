import { tool } from '@langchain/core/tools';
import { z } from 'zod';

import { cancelAppointment } from '../../service/appointments.js';
import { afterWrite, confirmationGate, toolContext } from './booking_context.js';

export const appointmentCancellationTool = tool(
  async ({ email, appointmentId }, config) => {
    if (!email?.trim()) {
      return JSON.stringify({
        ok: false,
        missingFields: ['email'],
        message: 'The email address used for the appointment is needed.',
      });
    }

    const blocked = await confirmationGate(config, { action: 'cancel', email, appointmentId });
    if (blocked) return blocked;

    const result = await cancelAppointment(email, toolContext(config).userId, appointmentId);
    await afterWrite(config, result.ok);
    return JSON.stringify(result);
  },
  {
    name: 'cancel_appointment',
    description: 'Cancel one scheduled appointment. Identify it with find_appointments first, then confirm with ask_confirmation. Does not cancel when no appointment or several appointments match and no id is given.',
    schema: z.object({
      email: z.string().trim().min(1).describe('Email address used to book the appointment'),
      appointmentId: z.string().trim().optional().describe('Exact id from find_appointments'),
    }),
  },
);
