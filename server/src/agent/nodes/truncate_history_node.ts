import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import type { AgentState } from '../state.js';
import { needsTruncation } from './truncate_history.js';

export function routeAfterProbe(state: AgentState) {
  if (state.route === 'cache_hit') return 'hit';
  return needsTruncation(state.messages, env.historyTokenBudget) ? 'truncate_history' : 'router';
}

export function truncateHistoryNode(_state: AgentState) {
  logger.info('history over budget; using verbatim tail');
  return { truncated: true };
}
