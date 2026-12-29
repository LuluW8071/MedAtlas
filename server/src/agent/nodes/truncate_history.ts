import type { BaseMessage } from '@langchain/core/messages';

function estimateTokens(message: BaseMessage): number {
  return Math.ceil(JSON.stringify(message.content).length / 4) + 4;
}

export function historyTokens(messages: BaseMessage[]): number {
  return messages.reduce((sum, message) => sum + estimateTokens(message), 0);
}

export function needsTruncation(messages: BaseMessage[], budget: number): boolean {
  return historyTokens(messages) > budget;
}

export function shouldStartSummarizing(messages: BaseMessage[], budget: number, ratio = 0.6): boolean {
  return historyTokens(messages) >= budget * ratio;
}

export function tailWithinBudget(messages: BaseMessage[], budget: number): BaseMessage[] {
  let used = 0;
  let start = messages.length;
  while (start > 0 && (used += estimateTokens(messages[start - 1])) <= budget) start -= 1;

  start = Math.min(start, messages.length - 1);
  while (start < messages.length - 1 && messages[start].type !== 'human') start += 1;

  return messages.slice(Math.max(start, 0));
}
