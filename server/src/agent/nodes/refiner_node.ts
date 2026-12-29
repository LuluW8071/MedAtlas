import { AIMessage } from '@langchain/core/messages';

import { agentConfig } from '../../config/agent_config.js';
import { logger } from '../../config/logger.js';
import { contextMessages } from '../context.js';
import { messageText } from '../message_text.js';
import { generationModel } from '../model.js';
import { buildRefinerPrompt } from '../prompt/prompt_loader.js';
import { cleanAnswer, dropRepeats, dropSeenImages, trimToComplete } from '../text_clean.js';
import type { RetrievedChunk } from '../../service/retrieve.js';
import type { AgentState } from '../state.js';

export function passthroughAnswer(citations: RetrievedChunk[], limit = 3): AIMessage {
  return new AIMessage(citations.slice(0, limit).map(c => `### ${c.topic}\n\n${c.text}`).join('\n\n'));
}

export function writtenText(response: AIMessage, maxTokens = generationModel.maxTokens): string {
  const text = cleanAnswer(messageText(response));
  const cutOff = response.response_metadata?.finish_reason === 'length' || (response.usage_metadata?.output_tokens ?? 0) >= (maxTokens ?? Infinity);
  return dropRepeats(cutOff ? trimToComplete(text) : text);
}

export const isUsableAnswer = (text: string) => text.trim() !== '' && !/^\s*(?:[{[]|```)/.test(text);

const EMPTY_ANSWER = 'I could not put together an answer to that. Could you rephrase your question, or ask about a specific condition?';

const NO_EVIDENCE = 'I could not find reliable information on that. I can help with health questions, such as a condition, symptom, test or treatment, and with booking appointments.';

const CLARIFY_ASSUMPTION = `\n\nTHIS QUESTION COULD MEAN MORE THAN ONE THING. The evidence covers one or two of those readings, so answer instead of asking. If it covers two, answer each under its own short bold label. If it covers one, open with a short clause naming that reading ("For gout: ..."). Then close with one short sentence, not a question, inviting the user to say if they meant something else.`;

export async function refinerNode(state: AgentState) {
  logger.info('refiner node start');
  const { citations, retrievedContext } = state;
  if (agentConfig.refiner.enabled && !citations.length) {
    logger.info({ queryLength: state.query.length }, 'no evidence; refiner skipped');
    return { messages: [new AIMessage(NO_EVIDENCE)], refinedContext: NO_EVIDENCE, grounding: '' as const, retraction: '' };
  }
  const evidence = dropSeenImages(retrievedContext, state.messages.filter(m => m.type === 'ai').map(messageText));
  const write = async () => writtenText(await generationModel.invoke([
    { role: 'system', content: await buildRefinerPrompt(evidence, state.query, state.guardrailNotice) + (state.clarifyAssumption ? CLARIFY_ASSUMPTION : '') },
    ...contextMessages(state),
  ]));
  let refinedContext = agentConfig.refiner.enabled ? await write() : cleanAnswer(messageText(passthroughAnswer(citations)));
  if (agentConfig.refiner.enabled && !isUsableAnswer(refinedContext)) {
    logger.warn({ queryLength: state.query.length }, 'writer output unusable; retrying once');
    refinedContext = await write();
    if (!isUsableAnswer(refinedContext)) refinedContext = '';
  }
  const empty = !refinedContext.trim();
  if (empty) refinedContext = EMPTY_ANSWER;

  logger.info({ mode: 'rag', chunkIds: citations.map(chunk => chunk.id), evidenceLength: retrievedContext.length, answerLength: refinedContext.length }, 'refiner node done');
  return { messages: [new AIMessage(refinedContext)], refinedContext, grounding: '' as const, retraction: '', ...(empty ? { citations: [] } : {}) };
}
