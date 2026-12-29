import { AIMessage } from '@langchain/core/messages';

import { logger } from '../../config/logger.js';
import { getCachedAnswer, normalizeQuery } from '../../service/answer_cache.js';
import { inspectUserInput } from '../guardrails/input_guardrail.js';
import { messageText } from '../message_text.js';
import { chatModel } from '../model.js';
import { noDashes } from '../text_clean.js';
import type { AgentState } from '../state.js';

async function lookup(query: string) {
  try {
    return await getCachedAnswer(query);
  } catch (error) {
    logger.warn({ err: error }, 'answer cache unavailable');
    return null;
  }
}

function hit(cached: NonNullable<Awaited<ReturnType<typeof lookup>>>, query: string) {
  return { route: 'cache_hit' as const, messages: [new AIMessage(cached.answer)], citations: cached.citations, refinedContext: cached.answer, query, followups: [], followupLabels: [] };
}

export async function fastCacheProbeNode(state: AgentState) {
  const humans = state.messages.filter(message => message.type === 'human');
  const firstTurn = humans.length === 1;
  const cached = firstTurn ? await lookup(messageText(humans[0])) : null;
  logger.info({ firstTurn, hit: Boolean(cached) }, 'fast cache probe');
  if (cached) return hit(cached, messageText(humans[0]));

  const latest = messageText(humans.at(-1)!);
  return {
    firstTurn, route: '' as const, query: '', citations: [], scopeTopics: [], retrievedContext: '', refinedContext: '',
    grounding: '' as const, retraction: '', clarifyAssumption: false, truncated: false, guardrailNotice: inspectUserInput(latest).notice,
  };
}

export function isRepeatedQuestion(state: AgentState): boolean {
  const humans = state.messages.filter(message => message.type === 'human').map(messageText);
  const latest = normalizeQuery(humans.at(-1) ?? '');
  return Boolean(latest) && humans.slice(0, -1).some(earlier => normalizeQuery(earlier) === latest);
}

export function answerAlreadyGiven(state: AgentState, answer: string): boolean {
  const target = normalizeQuery(answer);
  return state.messages.some(message => message.type === 'ai' && normalizeQuery(messageText(message)) === target);
}

const REWRITE_SYSTEM = `Rewrite this medical-information answer with light wording changes only. Keep the same meaning, facts, numbers, structure, Markdown (lists, headings, blockquote notes and warnings, image lines) and every qualification. Add nothing. Never use em dashes or en dashes. Reply with the rewritten answer only.`;

async function rewriteCached(answer: string): Promise<string> {
  try {
    const response = await chatModel.invoke([{ role: 'system', content: REWRITE_SYSTEM }, { role: 'user', content: answer }], { tags: ['langsmith:nostream'] });
    return noDashes(messageText(response)).trim() || answer;
  } catch (error) {
    logger.warn({ err: error }, 'cached answer rewrite failed');
    return answer;
  }
}

export async function cacheLookupNode(state: AgentState) {
  if (isRepeatedQuestion(state)) {
    logger.info({ queryLength: state.query.length }, 'cache lookup skipped: repeated question');
    return {};
  }
  const cached = await lookup(state.query);
  logger.info({ queryLength: state.query.length, hit: Boolean(cached) }, 'cache lookup');
  if (!cached) return {};
  if (!answerAlreadyGiven(state, cached.answer)) return hit(cached, state.query);
  return hit({ ...cached, answer: await rewriteCached(cached.answer) }, state.query);
}

export function routeAfterCache(state: AgentState, miss: string) {
  return state.route === 'cache_hit' ? 'hit' : miss;
}
