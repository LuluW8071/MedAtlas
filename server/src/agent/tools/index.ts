import { appointmentBookingTool } from './appointment_booking_tool.js';
import { appointmentCancellationTool } from './appointment_cancellation_tool.js';
import { appointmentReschedulingTool } from './appointment_rescheduling_tool.js';
import { deleteHealthNotesTool, getHealthNotesTool, saveHealthNoteTool, updateHealthNoteTool } from './health_context_tools.js';
import { askConfirmationTool, findAppointmentsTool, saveBookingDetailTool } from './booking_memory_tools.js';

export const bookingTools = [
  saveBookingDetailTool,
  findAppointmentsTool,
  askConfirmationTool,
  appointmentBookingTool,
  appointmentCancellationTool,
  appointmentReschedulingTool,
  saveHealthNoteTool,
  getHealthNotesTool,
  updateHealthNoteTool,
  deleteHealthNotesTool,
];
