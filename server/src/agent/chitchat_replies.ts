import type { BaseMessage } from '@langchain/core/messages';

import { messageText } from './message_text.js';
import { GREETING_WORD, hasPendingClarification, phrase } from './nodes/router_shortcuts.js';

const REPLIES = {
  greeting: [
    'Hi there! I can answer health questions or help you book an appointment. What would you like to know?',
    'Hello! How can I help you today? Ask me about a condition, symptom or treatment, or about booking an appointment.',
    'Hey! Good to see you. What can I help you with?',
    'Hi! I am MedAtlas. Ask me a medical question or tell me if you want to book an appointment.',
    'Hello there! What would you like to talk about today?',
  ],
  howAreYou: [
    'I am doing well, thanks for asking! How can I help you today?',
    'Doing great, thank you! Is there a health question or an appointment I can help with?',
    'All good here! What can I do for you today?',
    'I am well, thank you. What can I help you with?',
  ],
  identity: [
    'I am MedAtlas, an AI assistant for medical information and appointments. I give general information only and do not replace a doctor.',
    'I am MedAtlas, a virtual assistant. I can answer health questions in plain language and help you book, cancel or reschedule appointments.',
    'I am MedAtlas, an AI assistant here to help with health questions and appointments. I am not a person or a doctor.',
    'MedAtlas here! I am an AI assistant that explains medical topics and handles appointment bookings.',
  ],
  capabilities: [
    'I can answer questions about conditions, symptoms, tests, treatments and prevention, and I can book, cancel or reschedule appointments. What would you like to start with?',
    'I help in two ways: explaining medical topics in plain language, and managing your appointments. What do you need?',
    'You can ask me about a health condition, symptom or treatment, or ask me to book, cancel or reschedule an appointment.',
    'I answer general health questions and help with appointments. Just ask, and I will do my best.',
  ],
  thanks: [
    'You are welcome! Let me know if you have any other questions.',
    'Happy to help! Ask me anything else whenever you like.',
    'Anytime! Is there anything else I can help with?',
    'Glad I could help. Take care!',
    'No problem at all. I am here if you need anything else.',
  ],
  bye: [
    'Goodbye! Take care of yourself.',
    'Take care! Come back any time you have a question.',
    'See you! Stay healthy.',
    'Bye for now! Feel free to return whenever you need.',
  ],
};

type Kind = keyof typeof REPLIES;

const PHRASES: Array<[Kind, string[]]> = [
  ['howAreYou', ['how are you']],
  ['identity', ['who are you', 'what are you', 'are you an ai', 'are you a bot', 'are you human', 'who made you', 'who built you']],
  ['capabilities', ['what can you do', 'what do you do', 'how do you work', 'what can you help with', 'what can you answer', 'what do you know']],
  ['thanks', ['thanks', 'thx', 'thank you', 'thanks a lot', 'thank you so much', 'thanks so much', 'cheers']],
  ['bye', ['bye', 'goodbye', 'good bye', 'see you', 'take care', "that's all", 'thats all', 'good night']],
  ['greeting', ['good morning', 'good afternoon', 'good evening']],
];

function kindOf(text: string): Kind | null {
  const normalized = phrase(text);
  if (!normalized) return null;
  if (normalized.split(' ').every(word => GREETING_WORD.test(word))) return 'greeting';
  return PHRASES.find(([, phrases]) => phrases.includes(normalized))?.[0] ?? null;
}

/** Greetings, thanks and the like: nothing a chat could be named after. */
export const isSmallTalk = (text: string) => kindOf(text) !== null;

export function cannedReply(messages: BaseMessage[], random: () => number = Math.random): string | null {
  const last = messages.filter(message => message.type === 'human').at(-1);
  if (!last || hasPendingClarification(messages)) return null;
  const kind = kindOf(messageText(last));
  if (!kind) return null;
  const options = REPLIES[kind];
  return options[Math.floor(random() * options.length)]!;
}
