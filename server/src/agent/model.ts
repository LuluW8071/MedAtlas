import { ChatOpenAI } from '@langchain/openai';
import { agentConfig, type Effort } from '../config/agent_config.js';
import { env } from '../config/env.js';

function createModel(effort: Effort, writer = false) {
  const cap = writer && effort === 'none' ? agentConfig.localLlm.generation : undefined;
  if (env.modelProvider === 'local') {
    return new ChatOpenAI({
      model: env.localModel,
      apiKey: env.localApiKey,
      temperature: agentConfig.localLlm.temperature,
      maxTokens: cap?.maxTokens ?? agentConfig.localLlm.maxTokens[effort],
      modelKwargs: { chat_template_kwargs: { enable_thinking: effort !== 'none' }, ...(cap && { repeat_penalty: cap.repeatPenalty }) },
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
export const reasoningRouterModel = createModel(reasoning.router === 'none' ? 'low' : reasoning.router);
export const bookingModel = createModel(reasoning.booking);
export const clarifyModel = createModel(reasoning.clarify);
export const chitchatModel = createModel(reasoning.chitchat);
export const generationModel = createModel(reasoning.generation, true);
export const chatModel = createModel('none');
