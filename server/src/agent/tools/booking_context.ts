import type { RunnableConfig } from '@langchain/core/runnables';

import { clearPending, confirmationProblem, personKey, readMemory, type PendingConfirmation } from '../../service/booking_memory.js';

export interface ToolContext { threadId?: string; userId?: string; humanCount: number; lastReply: string }

export function toolContext(config?: RunnableConfig): ToolContext {
  const configurable = (config?.configurable ?? {}) as Record<string, unknown>;
  return {
    threadId: typeof configurable.thread_id === 'string' ? configurable.thread_id : undefined,
    userId: typeof configurable.userId === 'string' ? configurable.userId : undefined,
    humanCount: typeof configurable.humanCount === 'number' ? configurable.humanCount : 0,
    lastReply: typeof configurable.lastReply === 'string' ? configurable.lastReply : '',
  };
}

export async function confirmationGate(
  config: RunnableConfig | undefined,
  call: { action: PendingConfirmation['action']; email: string; startAt?: string; appointmentId?: string },
): Promise<string | undefined> {
  const { threadId, humanCount, lastReply } = toolContext(config);
  if (!threadId) return JSON.stringify({ ok: false, message: 'No active chat, so this cannot be confirmed.' });
  const memory = await readMemory(threadId);
  const problem = confirmationProblem(memory.pending, call, humanCount, lastReply);
  return problem ? JSON.stringify({ ok: false, needsConfirmation: true, message: problem }) : undefined;
}

export async function afterWrite(config: RunnableConfig | undefined, ok: boolean): Promise<void> {
  const { threadId } = toolContext(config);
  if (ok && threadId) await clearPending(threadId);
}

export { personKey };
