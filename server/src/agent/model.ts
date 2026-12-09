import { ChatOpenAI } from '@langchain/openai';
import { env } from '../config/env.js';

type Effort = 'none' | 'low' | 'medium';

// The local chat template accepts only high|medium|low, so "off" maps to its lowest setting.
const localEffort = { none: 'low', low: 'low', medium: 'medium' } as const;
const localMaxTokens = { none: 1536, low: 1536, medium: 3072 } as const;

function createModel(effort: Effort) {
  if (env.modelProvider === 'local') {
    return new ChatOpenAI({
      model: env.localModel,
      apiKey: env.localApiKey,
      temperature: 0,
      maxTokens: localMaxTokens[effort],
      modelKwargs: { reasoning_effort: localEffort[effort] },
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

export const chatModel = createModel('none');
export const generationModel = createModel('none');
export const routerModel = createModel('low');
