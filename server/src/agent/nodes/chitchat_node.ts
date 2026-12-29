import { AIMessage } from '@langchain/core/messages';

import { cannedReply } from '../chitchat_replies.js';
import { contextMessages } from '../context.js';
import { chitchatModel } from '../model.js';
import { loadPrompt } from '../prompt/prompt_loader.js';
import type { AgentState } from '../state.js';

export async function chitchatNode(state: AgentState) {
  const canned = cannedReply(state.messages);
  if (canned) return { messages: [new AIMessage(canned)], citations: [] };
  const response = await chitchatModel.invoke([
    { role: 'system', content: await loadPrompt('chitchat_node.md') },
    ...contextMessages(state),
  ]);
  return { messages: [response], citations: [] };
}
