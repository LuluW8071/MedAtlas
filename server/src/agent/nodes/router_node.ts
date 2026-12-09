import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import { z } from 'zod';

import { env } from '../../config/env.js';
import { agentConfig } from '../../config/agent_config.js';
import { logger } from '../../config/logger.js';
import { contextMessages } from '../context.js';
import { routerModel } from '../model.js';
import { loadPrompt } from '../prompt/prompt_loader.js';
import type { AgentState } from '../state.js';
import { routerShortcut } from './router_shortcuts.js';

const routeSchema = z.object({
  route: z.enum(['chitchat', 'knowledge_base', 'appointment', 'clarify']),
  query: z.string().describe('Standalone version of the latest user message'),
  topicName: z.string().describe('Disease or treatment the user names directly, else empty'),
});

const router = routerModel.withStructuredOutput(routeSchema, { name: 'route' });

const routes = ['appointment', 'knowledge_base', 'clarify', 'chitchat'] as const;

function parseLocalDecision(text: string, latest: string): z.infer<typeof routeSchema> {
  const field = (name: string) => text.match(new RegExp(`^\\s*${name}\\s*:[ \\t]*(.*)$`, 'im'))?.[1].trim() ?? '';
  const word = field('route').toLowerCase().replace(/[^a-z_]/g, '');
  const route = routes.find(candidate => word && (candidate.startsWith(word) || word.startsWith(candidate.slice(0, 5)))) ?? 'knowledge_base';
  return { route, query: field('query') || latest, topicName: field('topicName') };
}

/** Local router: stream the model so its reasoning tokens reach the client as custom `reasoning` events. */
async function streamLocalRoute(messages: Parameters<typeof routerModel.invoke>[0], config: LangGraphRunnableConfig) {
  let text = '';
  for await (const chunk of await routerModel.stream(messages, { tags: ['langsmith:nostream'] })) {
    const thought = chunk.additional_kwargs.reasoning_content;
    if (typeof thought === 'string' && thought) config.writer?.({ type: 'reasoning', token: thought });
    if (typeof chunk.content === 'string') text += chunk.content;
  }
  return text;
}

async function decideRoute(system: string, state: AgentState, config: LangGraphRunnableConfig) {
  const messages = [{ role: 'system' as const, content: system }, ...contextMessages(state)];
  const options = { tags: ['langsmith:nostream'] };
  if (env.modelProvider === 'cloud') return router.invoke(messages, options);
  const latest = String(messages.at(-1)?.content ?? '');
  return parseLocalDecision(await streamLocalRoute(messages, config), latest);
}

export async function routerNode(state: AgentState, config: LangGraphRunnableConfig) {
  // Deterministic shortcuts first, the LLM only when they do not apply.
  const shortcut = routerShortcut(state);
  if (shortcut) {
    logger.info(shortcut, 'router shortcut');
    return { ...shortcut, topicName: '', followups: [], followupLabels: [] };
  }

  const summary = state.historySummary ? `\n\nSummary of earlier conversation:\n${state.historySummary}` : '';
  const decision = await decideRoute(`${await loadPrompt('router_node.md')}${summary}`, state, config);
  logger.info(decision, 'router decision');
  return { route: decision.route, query: decision.query, topicName: decision.topicName.trim(), followups: [], followupLabels: [] };
}

export function routeAfterRouter(state: AgentState, clarifyEnabled: boolean = agentConfig.clarify.enabled) {
  if (state.route === 'clarify') return clarifyEnabled ? 'clarify' : 'cache_lookup';
  return state.route === 'knowledge_base' ? 'cache_lookup' : state.route === 'appointment' ? 'booking' : 'chitchat';
}
