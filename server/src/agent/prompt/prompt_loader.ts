import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../../config/env.js';

const promptCache = new Map<string, Promise<string>>();

async function readPromptFile(promptName: string): Promise<string> {
  const directories = [
    join(process.cwd(), 'src/agent/prompt'),
    join(process.cwd(), 'server/src/agent/prompt'),
    join(process.cwd(), 'dist/src/agent/prompt'),
    join(process.cwd(), 'server/dist/src/agent/prompt'),
  ];

  for (const directory of directories) {
    try {
      return await readFile(join(directory, env.modelProvider, promptName), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  throw new Error(`Prompt file not found: ${promptName}`);
}

export function loadPrompt(promptName: string): Promise<string> {
  const cachedPrompt = promptCache.get(promptName);
  if (cachedPrompt) return cachedPrompt;

  const prompt = readPromptFile(promptName).catch(error => {
    promptCache.delete(promptName);
    throw error;
  });
  promptCache.set(promptName, prompt);
  return prompt;
}

export function renderPrompt(template: string, values: Record<string, string>): string {
  return template.replace(/{{([a-z_]+)}}/g, (_match, key: string) => values[key] ?? '');
}

export async function buildBookingPrompt(guardrailNotice: string): Promise<string> {
  const bookingPrompt = await loadPrompt('booking_node.md');
  const runtime = runtimeValues();

  return renderPrompt(bookingPrompt, {
    ...runtime,
    guardrail_notice: guardrailNotice || 'No additional input safety notice.',
  });
}

export async function buildRefinerPrompt(
  retrievedContext: string,
  userQuery: string,
  guardrailNotice = '',
): Promise<string> {
  const refinerPrompt = await loadPrompt('refiner_node.md');
  return renderPrompt(refinerPrompt, {
    ...runtimeValues(),
    retrieved_context: retrievedContext || 'No retrieved evidence is available.',
    user_query: userQuery,
  }) + (guardrailNotice ? `\n\nSafety notice: ${guardrailNotice}` : '') + imageReminder(retrievedContext);
}

/** Last thing the writer reads when the evidence carries figures; a rule buried earlier gets ignored. */
function imageReminder(context: string): string {
  const lines = [...new Set(context.match(/!\[[^\]]*\]\(images\/[^)\s]+\)/g) ?? [])];
  if (!lines.length) return '';
  return `\n\nThe evidence contains figure lines of the form ![caption](ref):\n${lines.join('\n')}\nIf a figure shows the body part, lesion, device, procedure or diagram that your answer explains, include its exact line, unchanged, on its own line after the paragraph it illustrates (at most 2, each file only once in the whole answer, blank line before and after). A generic caption such as "figure" still shows that topic. Omit figures about other subjects.`;
}

function runtimeValues(): Record<string, string> {
  const now = new Date();
  const timezone = process.env.APPOINTMENT_TIMEZONE ?? 'Asia/Kathmandu';
  const dateFormatter = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeZone: timezone,
  });
  const timeFormatter = new Intl.DateTimeFormat('en-US', {
    timeStyle: 'long',
    timeZone: timezone,
  });

  return {
    current_date: dateFormatter.format(now),
    current_time: timeFormatter.format(now),
    timezone,
  };
}
