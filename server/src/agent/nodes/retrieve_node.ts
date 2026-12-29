import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { retrieveChunks } from '../../service/retrieve.js';
import { expandToSections } from '../../service/section.js';
import { formatRetrieval } from '../citations.js';
import type { AgentState } from '../state.js';

export async function retrieveNode(state: AgentState) {
  try {
    const citations = await retrieveChunks(state.query, env.topK, { topicName: state.topicName, topicTerms: state.scopeTopics });
    return { citations, retrievedContext: formatRetrieval(await expandToSections(citations)) };
  } catch (error) {
    logger.error({ err: error, queryLength: state.query.length }, 'retrieval failed');
    return { citations: [], retrievedContext: formatRetrieval([]) };
  }
}
