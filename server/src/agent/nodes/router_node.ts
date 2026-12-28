import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import { z } from 'zod';

import { env } from '../../config/env.js';
import { agentConfig } from '../../config/agent_config.js';
import { logger } from '../../config/logger.js';
import { contextMessages } from '../context.js';
import { reasoningRouterModel, routerModel } from '../model.js';
import { loadPrompt } from '../prompt/prompt_loader.js';
import { analyzeQuery, renderHints, repairSpelling } from '../query_hints.js';
import { messageText } from '../message_text.js';
import { loadTitles } from '../../service/topic_match.js';
import type { AgentState } from '../state.js';
import { inspectUserInput } from '../guardrails/input_guardrail.js';
import { hasPendingClarification, routerShortcut } from './router_shortcuts.js';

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
  const model = config.configurable?.reasoning ? reasoningRouterModel : routerModel;
  for await (const chunk of await model.stream(messages, { tags: ['langsmith:nostream'] })) {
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

let titleOverride: string[] | undefined;
/** Eval hook: use this topic list instead of the Redis one. */
export const useTopicTitles = (titles: string[] | undefined) => { titleOverride = titles; };

async function hintsFor(state: AgentState) {
  const titles = titleOverride ?? await loadTitles().catch(() => [] as string[]);
  const humans = state.messages.filter(message => message.type === 'human').map(messageText);
  const latest = analyzeQuery(humans.at(-1) ?? '', titles);
  const earlier = [...new Set(humans.slice(-4, -1).flatMap(text => analyzeQuery(text, titles).topics.map(t => t.title)))];
  return { latest, titles, earlier, humanCount: humans.length, prompt: renderHints(latest, earlier, humans.at(-1) ?? '') };
}

/** A demonstrative plus a generic health noun ("this medicine", "my test results") names nothing searchable. */
const POINTING = /\b(?:this|that|these|those|my)\s+(?:medicine|medication|drug|pill|test|result|results|report|scan|treatment|condition|symptom|symptoms)\b/i;

/** Small deterministic corrections for mistakes the router model makes at low reasoning; each acts only on the route the model chose. */
export function correctRoute(route: z.infer<typeof routeSchema>['route'], latest: string, hints: { topics: unknown[]; sections: string[]; earlierTopics: string[]; humanCount: number }) {
  const named = hints.topics.length > 0 || hints.sections.length > 0;
  // Steering text with no health subject is not a health question, whatever the model said.
  if ((route === 'knowledge_base' || route === 'clarify') && !named && inspectUserInput(latest).flagged) return 'chitchat' as const;
  // A topic spelled in the message means there is something to search.
  if (route === 'clarify' && hints.topics.length) return 'knowledge_base' as const;
  // Nothing earlier and no topic named (a section word like "side effects" is not one): "this medicine" has no referent.
  if (route === 'knowledge_base' && !hints.topics.length && hints.humanCount === 1 && POINTING.test(latest)) return 'clarify' as const;
  return route;
}

export async function routerNode(state: AgentState, config: LangGraphRunnableConfig) {
  // Deterministic shortcuts first, the LLM only when they do not apply.
  const shortcut = routerShortcut(state);
  if (shortcut) {
    logger.info(shortcut, 'router shortcut');
    return { ...shortcut, topicName: '', followups: [], followupLabels: [] };
  }

  const summary = state.historySummary ? `\n\nSummary of earlier conversation:\n${state.historySummary}` : '';
  const hints = await hintsFor(state);
  const decision = await decideRoute(`${await loadPrompt('router_node.md')}${summary}${hints.prompt}`, state, config);
  // Never two clarifying questions in a row: the user already answered one, however vaguely, so search instead.
  if (decision.route === 'clarify' && hasPendingClarification(state.messages)) decision.route = 'knowledge_base';
  const latestText = state.messages.filter(message => message.type === 'human').map(messageText).at(-1) ?? decision.query;
  decision.route = correctRoute(decision.route, latestText, { topics: hints.latest.topics, sections: hints.latest.sections, earlierTopics: hints.earlier, humanCount: hints.humanCount });
  // A metadata filter is applied only when exactly one title is spelled exactly in the message; otherwise the model's name stands.
  const sure = decision.route === 'knowledge_base' ? hints.latest.sure : undefined;
  logger.info({ ...decision, hintTopics: hints.latest.topics, sections: hints.latest.sections, sure }, 'router decision');
  // Only a knowledge-base query is rewritten; every other route keeps the user's words exactly. Spelling of rare terms is restored after the rewrite.
  let query = decision.route === 'knowledge_base' ? repairSpelling(decision.query, state.messages.map(messageText).join(' '), hints.titles) : latestText;
  // A follow-up that names no topic but whose earlier turn did: the model sometimes leaves the pronoun, so state the topic once.
  const carried = hints.earlier.at(-1);
  if (decision.route === 'knowledge_base' && carried && !hints.latest.topics.length && !query.toLowerCase().includes(carried.toLowerCase())) query = `${query} (${carried})`;
  return { route: decision.route, query, topicName: (sure ?? decision.topicName).trim(), followups: [], followupLabels: [] };
}

export function routeAfterRouter(state: AgentState, clarifyEnabled: boolean = agentConfig.clarify.enabled) {
  if (state.route === 'clarify') return clarifyEnabled ? 'clarify' : 'cache_lookup';
  return state.route === 'knowledge_base' ? 'cache_lookup' : state.route === 'appointment' ? 'booking' : 'chitchat';
}
