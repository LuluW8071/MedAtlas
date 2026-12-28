import type { AIMessage, BaseMessage } from '@langchain/core/messages';

import { messageText } from '../message_text.js';
import type { AgentState } from '../state.js';

// Whole-message matches only: "hello, what is anemia" must still reach the router.
const CHITCHAT_WORDS = new Set(['hi', 'hello', 'hey', 'thanks', 'thx', 'bye', 'goodbye', 'cheers']);
const CHITCHAT_PHRASES = new Set([
  'thank you', 'thanks a lot', 'good morning', 'good afternoon', 'good evening', 'good night',
  'who are you', 'what are you', 'what can you do', 'what do you do', 'how do you work',
  'what can you help with', 'what can you answer', 'what do you know', 'are you an ai',
  'are you a bot', 'are you human', 'who made you', 'who built you', 'how are you',
  'see you', 'take care', "that's all", 'thats all', 'good bye',
]);
const ACKNOWLEDGEMENTS = new Set([
  'ok', 'okay', 'k', 'kk', 'sure', 'yes', 'yeah', 'yep', 'got it', 'alright', 'cool', 'great', 'nice',
  'perfect', 'noted', 'fine', 'no', 'nope', 'nah', 'understood', 'makes sense',
]);

export const GREETING_WORD = /^(?:h+i+|he+y+|he+l+o+|hola|namaste)$/;

export const phrase = (text: string) => text.toLowerCase().replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();

export function isObviousChitchat(text: string): boolean {
  const normalized = phrase(text);
  if (!normalized) return false;
  const words = normalized.split(' ');
  return words.every(word => CHITCHAT_WORDS.has(word) || GREETING_WORD.test(word)) || CHITCHAT_PHRASES.has(normalized) || ACKNOWLEDGEMENTS.has(normalized);
}

/** True when the assistant's last turn was a clarifying question, so a short reply ("no") is an answer, not small talk. */
export function hasPendingClarification(messages: BaseMessage[]): boolean {
  const lastHuman = messages.map(message => message.type).lastIndexOf('human');
  const previous = messages[lastHuman - 1];
  return previous?.type === 'ai' && previous.additional_kwargs?.clarification === true;
}

const APPOINTMENT_WORDS = /\b(appointments?|bookings?|booked|reschedul\w*)\b/i;
const CHANGE_WORDS = /\b(change|move|shift|reschedul\w*|cancel|postpone|today|tonight|tomorrow|tmrw|tmr|day after|next (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|same (?:time|day)|earlier|later|morning|afternoon|evening|\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2})\b/i;

/** True when the assistant's last turn was about an appointment and the reply changes a date or time or cancels. */
export function isAppointmentFollowUp(messages: BaseMessage[], text: string): boolean {
  const lastHuman = messages.map(message => message.type).lastIndexOf('human');
  const previous = messages[lastHuman - 1];
  return previous?.type === 'ai' && APPOINTMENT_WORDS.test(messageText(previous)) && CHANGE_WORDS.test(text);
}

/** True when the assistant's last turn ran booking tools and the reply is a short statement, not a question ("yes go ahead", "can you save it again"). */
export function isBookingFollowUp(messages: BaseMessage[], text: string): boolean {
  const humans = messages.flatMap((message, i) => message.type === 'human' ? [i] : []);
  if (humans.length < 2 || text.includes('?') || text.split(/\s+/).length > 8) return false;
  if (/^(?:thanks|thank you|thx|cheers|bye|goodbye|good bye)\b/i.test(text)) return false;
  return messages.slice(humans.at(-2)! + 1, humans.at(-1)).some(message => message.type === 'tool' || (message.type === 'ai' && ((message as AIMessage).tool_calls?.length ?? 0) > 0));
}

/** Router shortcuts: skip the router LLM for a follow-up click or whole-message small talk. */
export function routerShortcut(state: AgentState): { route: 'knowledge_base' | 'chitchat' | 'appointment'; query: string; scopeTopics?: string[] } | null {
  const text = messageText(state.messages.filter(message => message.type === 'human').at(-1)!).trim();
  if (hasPendingClarification(state.messages)) return null;
  if (state.followups.includes(text)) return { route: 'knowledge_base', query: text, scopeTopics: state.followupTopics ?? [] };
  if (isAppointmentFollowUp(state.messages, text) || isBookingFollowUp(state.messages, text)) return { route: 'appointment', query: text };
  return isObviousChitchat(text) ? { route: 'chitchat', query: text } : null;
}
