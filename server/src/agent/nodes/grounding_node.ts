import { AIMessage } from '@langchain/core/messages';
import { END } from '@langchain/langgraph';

import { agentConfig } from '../../config/agent_config.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { putCachedAnswer } from '../../service/answer_cache.js';
import { decisions, estimateTokens } from '../../service/gemini_decisions.js';
import { messageText } from '../message_text.js';
import type { AgentState } from '../state.js';

const VERDICT_CRITERIA = [
  'Not supported: the answer confidently states a number, dose, name, condition, step or other fact that the evidence does not contain or implies, or contradicts the evidence.',
  'Partly supported: the main points follow from the evidence, but some plain-fact detail is not in it.',
  'Supported: the claims are backed by the evidence, including paraphrase, summary, and ordinary consequences of what the evidence says.',
];

const INSTRUCTIONS = `You verify whether a medical answer is reasonably supported by the evidence. Judge like a careful auditor asking "did this answer invent or distort a fact", not "does every word match". Paraphrase, merging several evidence sentences, fixing obvious typos from the evidence, and formatting are fine. Mark Not supported only when the answer plainly asserts something as fact that the evidence does not contain or that contradicts it. An answer that hedges, says the information is not available, or asks the user a clarifying question is Supported.`;

/** Withdraw when the check puts at least this much probability on "Not supported". */
export const UNSUPPORTED_AT = 0.5;

const RETRACTION = 'I could not be sure my answer was accurate, so I am withdrawing it rather than risk giving you something wrong. Could you rephrase your question, or ask about a specific condition? For anything urgent, please speak with a clinician.';

/** Probability (Gemini Decisions) that the answer states something the evidence does not support. */
export async function unsupportedProbability(evidence: string, answer: string): Promise<number> {
  const input = `Evidence:\n${evidence}\n\nAnswer to verify:\n${answer}`;
  const questions = { grounded: { type: 'score', instructions: `${INSTRUCTIONS}\n\nIs the answer supported by the evidence?`, criteria: VERDICT_CRITERIA } };
  const answers = await decisions<{ score: number; probabilities?: Record<string, number> }>(input, questions, estimateTokens(input) + estimateTokens(INSTRUCTIONS));
  // Probability of the lowest level; the continuous score is the fallback when it is missing.
  return answers.grounded.probabilities?.['0'] ?? (answers.grounded.score < 0.5 ? 1 : 0);
}

/** Second, independent check of the written answer against the evidence it was written from (Gemini Decisions). A failed check withdraws the answer; only a verified answer is cached. */
export async function groundingNode(state: AgentState) {
  const { refinedContext, retrievedContext, citations } = state;
  const cacheable = citations.length > 0 && !state.clarifyAssumption && !refinedContext.includes('<ifm|');
  const store = () => putCachedAnswer(state.firstTurn ? [rawQueryOf(state), state.query] : [state.query], refinedContext, citations)
    .catch(error => logger.warn({ err: error }, 'answer cache write failed'));

  if (!cacheable) return { grounding: '' as const };
  if (!agentConfig.grounding.enabled || !env.geminiApiKeys.length) {
    await store();
    return { grounding: '' as const };
  }

  let unsupported: number;
  try {
    unsupported = await unsupportedProbability(retrievedContext, refinedContext);
  } catch (error) {
    // Inconclusive, not approved: the answer stands but is not cached.
    logger.warn({ err: error }, 'grounding check failed; answer kept uncached');
    return { grounding: 'unverified' as const };
  }

  logger.info({ unsupported }, 'grounding verdict');
  if (unsupported < UNSUPPORTED_AT) {
    await store();
    return { grounding: 'supported' as const };
  }

  const answerId = [...state.messages].reverse().find(message => message.type === 'ai')?.id;
  logger.warn({ query: state.query, refinedContext }, 'grounding withdrew answer');
  return {
    grounding: 'not_supported' as const,
    retraction: RETRACTION,
    messages: [new AIMessage({ content: RETRACTION, id: answerId })],
    refinedContext: RETRACTION,
    citations: [],
    followups: [],
    followupLabels: [],
  };
}

export const routeAfterGrounding = (state: AgentState) => state.grounding === 'not_supported' || !agentConfig.followup.enabled ? END : 'followup';

function rawQueryOf(state: AgentState): string {
  const human = [...state.messages].reverse().find(message => message.type === 'human');
  return human ? messageText(human) : state.query;
}
