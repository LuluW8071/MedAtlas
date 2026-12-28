import { ChatOpenAI } from '@langchain/openai';
import { agentConfig, type Effort } from '../config/agent_config.js';
import { env } from '../config/env.js';

function createModel(effort: Effort) {
  if (env.modelProvider === 'local') {
    return new ChatOpenAI({
      model: env.localModel,
      apiKey: env.localApiKey,
      temperature: agentConfig.localLlm.temperature,
      maxTokens: agentConfig.localLlm.maxTokens[effort],
      // The local chat template has no effort levels, only enable_thinking: on for low/medium, off for none.
      modelKwargs: { chat_template_kwargs: { enable_thinking: effort !== 'none' } },
      configuration: {
        baseURL: `${env.localBaseUrl.replace(/\/+$/, '')}/v1`,
        defaultHeaders: { 'ngrok-skip-browser-warning': '1' },
      },
    });
  }

  return new ChatOpenAI({
    model: process.env.OPENAI_MODEL ?? 'gpt-6-luna',
    modelKwargs: { reasoning_effort: effort, max_completion_tokens: 1024 },
    apiKey: process.env.OPENAI_API_KEY,
    configuration: process.env.OPENAI_BASE_URL
      ? { baseURL: process.env.OPENAI_BASE_URL }
      : undefined,
  });
}

const { reasoning } = agentConfig;
export const routerModel = createModel(reasoning.router);
/** Router for a turn whose user asked to see reasoning: always thinks, even when REASONING_ROUTER is none. */
export const reasoningRouterModel = createModel(reasoning.router === 'none' ? 'low' : reasoning.router);
export const bookingModel = createModel(reasoning.booking);
export const clarifyModel = createModel(reasoning.clarify);
export const chitchatModel = createModel(reasoning.chitchat);
export const generationModel = createModel(reasoning.generation);
/** Utility calls (history summary, cache rewrite, follow-ups, eval judge): never reasons. */
export const chatModel = createModel('none');
