import { AIMessage } from '@langchain/core/messages';

import { agentConfig } from '../../config/agent_config.js';
import { logger } from '../../config/logger.js';
import { contextMessages } from '../context.js';
import { messageText } from '../message_text.js';
import { generationModel } from '../model.js';
import { buildRefinerPrompt } from '../prompt/prompt_loader.js';
import { cleanAnswer, dropSeenImages } from '../text_clean.js';
import type { RetrievedChunk } from '../../service/retrieve.js';
import type { AgentState } from '../state.js';

export function passthroughAnswer(citations: RetrievedChunk[], limit = 3): AIMessage {
  return new AIMessage(citations.slice(0, limit).map(c => `### ${c.topic}\n\n${c.text}`).join('\n\n'));
}

/** The writer answers in prose with light Markdown. Empty text, a JSON object or array, or a fenced code block means something went wrong. */
export const isUsableAnswer = (text: string) => text.trim() !== '' && !/^\s*(?:[{[]|```)/.test(text);

const EMPTY_ANSWER = 'I could not put together an answer to that. Could you rephrase your question, or ask about a specific condition?';

const NO_EVIDENCE = 'I could not find reliable information on that. I can help with health questions, such as a condition, symptom, test or treatment, and with booking appointments.';

const CLARIFY_ASSUMPTION = `\n\nTHIS QUESTION COULD MEAN MORE THAN ONE THING. The evidence covers one or two of those readings, so answer instead of asking. If it covers two, answer each under its own short bold label. If it covers one, open with a short clause naming that reading ("For gout: ..."). Then close with one short sentence, not a question, inviting the user to say if they meant something else.`;

export async function refinerNode(state: AgentState) {
  logger.info('refiner node start');
  const { citations, retrievedContext } = state;
  // Nothing passed retrieval (off-topic or below the score cutoff): skip the writer rather than let it improvise.
  if (agentConfig.refiner.enabled && !citations.length) {
    logger.info({ query: state.query }, 'no evidence; refiner skipped');
    return { messages: [new AIMessage(NO_EVIDENCE)], refinedContext: NO_EVIDENCE, grounding: '' as const, retraction: '' };
  }
  // Figures already shown are removed from the evidence, so the writer never emits one that would vanish later.
  const evidence = dropSeenImages(retrievedContext, state.messages.filter(m => m.type === 'ai').map(messageText));
  const write = async () => cleanAnswer(messageText(await generationModel.invoke([
    { role: 'system', content: await buildRefinerPrompt(evidence, state.query, state.guardrailNotice) + (state.clarifyAssumption ? CLARIFY_ASSUMPTION : '') },
    ...contextMessages(state),
  ])));
  let refinedContext = agentConfig.refiner.enabled ? await write() : cleanAnswer(messageText(passthroughAnswer(citations)));
  // Unusable output (empty, or raw JSON or code the app never produces: a sign the user's message hijacked the format) gets one retry, then a plain fallback.
  if (agentConfig.refiner.enabled && !isUsableAnswer(refinedContext)) {
    logger.warn({ query: state.query }, 'writer output unusable; retrying once');
    refinedContext = await write();
    if (!isUsableAnswer(refinedContext)) refinedContext = '';
  }
  const empty = !refinedContext.trim();
  if (empty) refinedContext = EMPTY_ANSWER;

  logger.info({ mode: 'rag', retrievedContext, refinedContext }, 'refiner node done');
  // The fallback has no evidence behind it: no sources, no grounding check, no cache entry.
  return { messages: [new AIMessage(refinedContext)], refinedContext, grounding: '' as const, retraction: '', ...(empty ? { citations: [] } : {}) };
}
