import { AIMessage, type BaseMessage } from '@langchain/core/messages';

import { agentConfig } from '../config/agent_config.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { formatRetrieval } from '../agent/citations.js';
import { messageText } from '../agent/message_text.js';
import { generationModel } from '../agent/model.js';
import { unsupportedProbability, UNSUPPORTED_AT } from '../agent/nodes/grounding_node.js';
import { isUsableAnswer } from '../agent/nodes/refiner_node.js';
import { buildRefinerPrompt } from '../agent/prompt/prompt_loader.js';
import { cleanAnswer, dropSeenImages } from '../agent/text_clean.js';
import type { getAgentGraph } from '../agent/graph.js';
import { retrieveChunks, type RetrievedChunk } from './retrieve.js';
import { expandToSections } from './section.js';

/** Twice the normal answer depth. */
const SEE_MORE_DEPTH = Math.min(env.retrieveTopK, env.topK * 2);

const CONTINUATION = `\n\nTHIS IS AN EXPANSION. The user already read the answer below and asked "See more". Write ONLY new detail from the evidence that the answer does not already say: conditions, exceptions, limits, steps or causes it skipped, figures, warnings. Do not repeat or reword anything already said, do not greet, do not summarize. Use the same style and no heading. If the evidence adds nothing relevant, reply with exactly NONE.`;

/** Wider search for the thread's last knowledge-base answer; the new text is appended to the stored answer. Null when there is nothing safe to add. */
export async function seeMore(graph: Awaited<ReturnType<typeof getAgentGraph>>, threadId: string): Promise<{ text: string; citations: RetrievedChunk[] } | null> {
  const config = { configurable: { thread_id: threadId } };
  const { values } = await graph.getState(config);
  const messages = (values.messages ?? []) as BaseMessage[];
  const last = [...messages].reverse().find(message => message.type === 'ai');
  // Only a grounded knowledge-base answer can be extended: not small talk, clarification or booking.
  if (!last || values.route !== 'knowledge_base' || !values.citations?.length || !values.query) return null;

  const chunks = await retrieveChunks(values.query, SEE_MORE_DEPTH, { topicName: values.topicName });
  if (!chunks.length) return null;
  const base = messageText(last);
  const evidence = dropSeenImages(formatRetrieval(await expandToSections(chunks)), messages.filter(m => m.type === 'ai').map(messageText));
  const generated = cleanAnswer(messageText(await generationModel.invoke([
    { role: 'system', content: await buildRefinerPrompt(evidence, values.query, values.guardrailNotice) + CONTINUATION },
    ...messages,
  ])));
  if (!isUsableAnswer(generated) || /^NONE\b/i.test(generated.trim())) return null;

  // Only the new text is checked: the earlier answer may rest on chunks outside this search. A failed check drops the addition.
  if (agentConfig.grounding.enabled && env.geminiApiKeys.length) {
    try {
      if (await unsupportedProbability(evidence, generated) >= UNSUPPORTED_AT) return null;
    } catch (error) {
      logger.warn({ err: error }, 'see more grounding check failed; addition dropped');
      return null;
    }
  }

  await graph.updateState(config, { messages: [new AIMessage({ content: `${base.trimEnd()}\n\n${generated}`, id: last.id })], citations: chunks });
  return { text: generated, citations: chunks };
}
