import { AIMessage } from '@langchain/core/messages';

import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { retrieveChunks, type RetrievedChunk } from '../../service/retrieve.js';
import { expandToSections } from '../../service/section.js';
import { formatRetrieval } from '../citations.js';
import { contextMessages } from '../context.js';
import { messageText } from '../message_text.js';
import { clarifyModel } from '../model.js';
import { loadPrompt } from '../prompt/prompt_loader.js';
import type { AgentState } from '../state.js';

const SEARCH_DEPTH = 10;
const MAX_TOPICS_SHOWN = 6;
const MAX_TOPICS_TO_ANSWER = 2;
const MAX_OPTIONS = 4;

type Topic = { topic: string; excerpt: string; chunks: RetrievedChunk[] };
type Decision = ({ action: 'answer'; use: number[] } | { action: 'ask'; question: string }) | null;

export function groupByTopic(chunks: RetrievedChunk[]): Topic[] {
  const topics = new Map<string, Topic>();
  for (const chunk of [...chunks].sort((a, b) => b.score - a.score)) {
    const text = chunk.text.replace(/^#.*$/gm, '').replace(/\s+/g, ' ').trim();
    const entry = topics.get(chunk.topic) ?? { topic: chunk.topic, excerpt: text.length > 300 ? `${text.slice(0, 300).replace(/\s\S*$/, '')} ...` : text, chunks: [] };
    entry.chunks.push(chunk);
    topics.set(chunk.topic, entry);
  }
  return [...topics.values()];
}

export function parseDecision(text: string, topicCount: number): Decision {
  const answer = text.match(/^\s*ANSWER\s*:\s*([\d,\s]+)/im);
  if (answer) {
    const use = [...new Set(answer[1].split(',').map(n => Number(n.trim())).filter(n => n >= 1 && n <= topicCount))];
    return { action: 'answer', use: use.length ? use : [1] };
  }
  const ask = text.match(/^\s*ASK\s*:\s*(.+)$/im)?.[1].trim();
  return ask ? { action: 'ask', question: ask } : null;
}

function fallbackDecision(topics: Topic[]): NonNullable<Decision> {
  if (topics.length <= MAX_TOPICS_TO_ANSWER) return { action: 'answer', use: topics.map((_, i) => i + 1) };
  const names = topics.slice(0, MAX_OPTIONS).map(t => t.topic);
  return { action: 'ask', question: `Which do you mean: ${names.slice(0, -1).join(', ')} or ${names.at(-1)}, or something else?` };
}

export async function clarifyNode(state: AgentState) {
  const question = (query: string) => ({ messages: [new AIMessage({ content: query, additional_kwargs: { clarification: true } })], citations: [] });
  const askWithoutSearch = async () => {
    const response = await clarifyModel.invoke([{ role: 'system', content: await loadPrompt('clarify_node.md') }, ...contextMessages(state)]);
    response.additional_kwargs = { ...response.additional_kwargs, clarification: true };
    return { messages: [response], citations: [] };
  };

  let topics: Topic[];
  try {
    topics = groupByTopic(await retrieveChunks(state.query, SEARCH_DEPTH)).slice(0, MAX_TOPICS_SHOWN);
  } catch (error) {
    logger.warn({ err: error, queryLength: state.query.length }, 'clarify search failed; asking without it');
    return askWithoutSearch();
  }
  if (!topics.length) return askWithoutSearch();

  let decision: Decision;
  try {
    const listed = topics.map((t, i) => `[${i + 1}] ${t.topic}\n${t.excerpt}`).join('\n\n');
    const response = await clarifyModel.invoke([
      { role: 'system', content: await loadPrompt('clarify_decide.md') },
      ...contextMessages(state).slice(-6),
      { role: 'user', content: `Question: ${state.query}\n\nTopics found:\n\n${listed}` },
    ], { tags: ['langsmith:nostream'] });
    decision = parseDecision(messageText(response), topics.length);
  } catch (error) {
    logger.warn({ err: error }, 'clarify decision failed; counting topics instead');
    decision = null;
  }
  const final = decision ?? fallbackDecision(topics);

  if (final.action === 'ask') {
    logger.info({ topics: topics.length }, 'clarify: asking with options from the search');
    return question(final.question);
  }
  const chosen = final.use.slice(0, MAX_TOPICS_TO_ANSWER).map(i => topics[i - 1]);
  logger.info({ topics: chosen.length }, 'clarify: answering from the search');
  const citations = chosen.flatMap(t => t.chunks).sort((a, b) => b.score - a.score).slice(0, env.topK);
  return { route: 'knowledge_base' as const, clarifyAssumption: true, citations, retrievedContext: formatRetrieval(await expandToSections(citations)) };
}
