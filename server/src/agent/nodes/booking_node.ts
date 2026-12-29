import { AIMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import type { StructuredToolInterface } from '@langchain/core/tools';

import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { contextMessages } from '../context.js';
import { bookingModel } from '../model.js';
import { messageText } from '../message_text.js';
import { NOTE_PLACEHOLDER, pendingNote, renderMemory, readMemory, touchMemory, type BookingMemory } from '../../service/booking_memory.js';
import { buildBookingPrompt } from '../prompt/prompt_loader.js';
import { bookingTools } from '../tools/index.js';
import type { AgentState } from '../state.js';

const MAX_STEPS = 6;
const modelWithTools = bookingModel.bindTools(bookingTools, { parallel_tool_calls: false });
const toolsByName: Record<string, StructuredToolInterface> = Object.fromEntries(bookingTools.map(tool => [tool.name, tool]));

const TOOL_MARKUP = /<ifm\|tool_calls?>|<function\s+name=/;
const DATE_KEYS = new Set(['date', 'appointmentdate', 'appointment_date', 'newdate', 'new_date']);
const TIME_KEYS = new Set(['time', 'appointmenttime', 'appointment_time', 'newtime', 'new_time']);

type MarkupCall = { name: string; args: Record<string, unknown>; id: string; type: 'tool_call' };

function toCall(rawName: string, pairs: Array<[string, string]>, index: number): MarkupCall | undefined {
  const name = rawName.toLowerCase();
  const tool = bookingTools.find(candidate => candidate.name === name || candidate.name.startsWith(name.replace(/s$/, '').slice(0, 5)));
  if (!tool) return undefined;
  const args: Record<string, unknown> = {};
  let date = '', time = '';
  for (const [key, value] of pairs) {
    const lower = key.toLowerCase();
    if (DATE_KEYS.has(lower)) date = value.trim();
    else if (TIME_KEYS.has(lower)) time = value.trim();
    else args[lower === 'startat' || lower === 'start_at' ? 'startAt' : key] = value.trim();
  }
  if (date && time && !args.startAt) args.startAt = `${date}T${time}`;
  return { name: tool.name, args, id: `markup-${Date.now()}-${index}`, type: 'tool_call' };
}

export function parseMarkupCalls(text: string): MarkupCall[] {
  const ifmName = text.match(/<ifm\|tool_call>\s*([\w-]+)/)?.[1];
  if (ifmName) {
    const pairs = [...text.matchAll(/<ifm\|arg_key>\s*([\w-]+)\s*<\/ifm\|arg_key>\s*<ifm\|arg_value>([\s\S]*?)<\/ifm\|arg_value>/g)].map(m => [m[1]!, m[2]!] as [string, string]);
    return [toCall(ifmName, pairs, 0)].filter((call): call is MarkupCall => !!call);
  }
  return [...text.matchAll(/<function\s+name="([\w-]+)"\s*>([\s\S]*?)<\/function>/g)]
    .map((m, index) => toCall(m[1]!, [...m[2]!.matchAll(/<param\s+name="([\w-]+)"\s*>([\s\S]*?)<\/param>/g)].map(p => [p[1]!, p[2]!] as [string, string]), index))
    .filter((call): call is MarkupCall => !!call);
}

function confirmedAppointmentContext(messages: AgentState['messages']): string {
  const calls = new Map<string, { name: string; args: Record<string, unknown> }>();
  const appointments = new Map<string, string>();

  for (const message of messages) {
    if (message instanceof AIMessage) {
      for (const call of message.tool_calls ?? []) {
        if (call.id) calls.set(call.id, { name: call.name, args: call.args });
      }
      continue;
    }
    if (!(message instanceof ToolMessage)) continue;

    const call = calls.get(message.tool_call_id);
    if (!call || !['book_appointment', 'cancel_appointment', 'reschedule_appointment'].includes(call.name)) continue;
    const email = typeof call.args.email === 'string' ? call.args.email : '';
    if (!email) continue;

    try {
      const toolResult = typeof message.content === 'string' ? message.content : message.content.map(String).join('');
      const result = JSON.parse(toolResult) as { ok?: boolean };
      if (!result.ok) continue;
      const operation = call.name === 'cancel_appointment' ? 'successfully cancelled' : 'currently scheduled';
      appointments.set(email, `- Appointment associated with ${email} is ${operation}.`);
    } catch {
      continue;
    }
  }

  return [...appointments.values()].join('\n');
}

function redactArgs(call: NonNullable<AIMessage['tool_calls']>[number]) {
  const key = call.name === 'save_health_note' || call.name === 'update_health_note' ? 'text'
    : call.name === 'ask_confirmation' && call.args.action === 'remember' ? 'startAt' : undefined;
  if (!key) return call;
  const args: Record<string, unknown> = { ...call.args, [key]: NOTE_PLACEHOLDER };
  if (call.name === 'ask_confirmation') delete args.appointmentId;
  return { ...call, args };
}

export function redactTurn(turn: BaseMessage[]): BaseMessage[] {
  return turn.map(message => {
    if (message instanceof AIMessage) {
      if (!message.tool_calls?.length && !message.invalid_tool_calls?.length) return message;
      return new AIMessage({ id: message.id, content: messageText(message), tool_calls: (message.tool_calls ?? []).map(redactArgs), usage_metadata: message.usage_metadata });
    }
    if (!(message instanceof ToolMessage) || message.name !== 'get_health_notes') return message;
    let content: string;
    try {
      const result = JSON.parse(messageText(message)) as { notes?: Array<Record<string, unknown>> };
      content = JSON.stringify({ ...result, notes: result.notes?.map(note => ({ ...note, text: NOTE_PLACEHOLDER })) });
    } catch {
      content = NOTE_PLACEHOLDER;
    }
    return new ToolMessage({ id: message.id, tool_call_id: message.tool_call_id, name: message.name, content });
  });
}

async function loadMemory(threadId: string | undefined): Promise<BookingMemory> {
  if (!threadId) return { people: {} };
  try {
    await touchMemory(threadId);
    return await readMemory(threadId);
  } catch (error) {
    logger.warn({ err: error }, 'booking memory unavailable');
    return { people: {} };
  }
}

async function runTool(call: NonNullable<AIMessage['tool_calls']>[number], config: RunnableConfig): Promise<ToolMessage> {
  const tool = toolsByName[call.name];
  if (!tool) return new ToolMessage({ tool_call_id: call.id ?? call.name, content: JSON.stringify({ ok: false, message: 'Unknown tool.' }) });
  try {
    return await tool.invoke(call, config) as ToolMessage;
  } catch (error) {
    logger.warn({ err: error, tool: call.name }, 'booking tool failed');
    return new ToolMessage({ tool_call_id: call.id ?? call.name, content: JSON.stringify({ ok: false, message: 'That step failed. Tell the user and offer to try again.' }) });
  }
}

export async function bookingNode(state: AgentState, config?: RunnableConfig) {
  logger.info({ messageCount: state.messages.length }, 'booking node start');

  const threadId = (config?.configurable as { thread_id?: string } | undefined)?.thread_id;
  const humans = state.messages.filter(message => message.type === 'human');
  const humanCount = humans.length;
  const lastReply = humans.length ? messageText(humans.at(-1)!) : '';
  const toolConfig: RunnableConfig = { ...config, configurable: { ...config?.configurable, humanCount, lastReply } };

  const basePrompt = await buildBookingPrompt(state.guardrailNotice);
  const history = contextMessages(state);
  const appointmentContext = confirmedAppointmentContext(history);
  const memory = await loadMemory(threadId);
  const note = threadId ? pendingNote(threadId, memory.pending) : undefined;
  const systemPrompt = [
    basePrompt,
    `## Known so far (this chat, last hour)\n${renderMemory(memory)}\nNever ask again for anything listed here. If the user corrects a value, save the new one with save_booking_detail and acknowledge the change. If it is unclear which person or which detail they mean, ask.`,
    note && `## Note awaiting the user's yes or no\nIf they say yes, call save_health_note with exactly this text: ${JSON.stringify(note)}`,
    appointmentContext && `## Confirmed appointment context\n${appointmentContext}\nUse this verified conversation context when the latest request refers to one of these appointments. Ask for identifying information only when context remains ambiguous.`,
  ].filter(Boolean).join('\n\n');

  const turn: BaseMessage[] = [];
  for (let step = 0; step < MAX_STEPS; step += 1) {
    let response: AIMessage = await modelWithTools.invoke([{ role: 'system', content: systemPrompt }, ...history, ...turn]);
    if (env.modelProvider === 'local' && !response.tool_calls?.length && TOOL_MARKUP.test(messageText(response))) {
      const parsed = parseMarkupCalls(messageText(response));
      response = parsed.length
        ? new AIMessage({ content: '', tool_calls: parsed })
        : new AIMessage('Sorry, I could not process that. Could you tell me the details again?');
    }
    turn.push(response);
    const calls = response.tool_calls ?? [];
    if (!calls.length) break;
    for (const call of calls) turn.push(await runTool(call, toolConfig));
  }

  if (turn.at(-1)?.type === 'tool') turn.push(await bookingModel.invoke([{ role: 'system', content: systemPrompt }, ...history, ...turn]));

  const last = turn.at(-1);
  const reply = (last && last.type === 'ai' ? messageText(last) : '') || 'Sorry, something went wrong. Could you try again?';
  logger.info({ steps: turn.length, tools: turn.flatMap(message => (message instanceof AIMessage ? message.tool_calls ?? [] : [])).map(call => call.name) }, 'booking node done');

  return { messages: redactTurn(turn), retrievedContext: '', refinedContext: reply, citations: [] };
}
