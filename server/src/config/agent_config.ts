import 'dotenv/config';

export type Effort = 'none' | 'low' | 'medium';

const effort = (name: string, fallback: Effort): Effort => {
  const value = process.env[name]?.trim().toLowerCase();
  return value === 'none' || value === 'low' || value === 'medium' ? value : fallback;
};
const flag = (name: string, fallback: boolean) => {
  const value = process.env[name]?.trim().toLowerCase();
  return value === 'true' ? true : value === 'false' ? false : fallback;
};
const number = (name: string, fallback: number) => Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback;

export const agentConfig = {
  clarify: { enabled: true },
  followup: { enabled: true, count: 1 },
  grounding: { enabled: true },
  refiner: { enabled: true },
  semanticCache: { enabled: flag('SEMANTIC_CACHE', true), threshold: Math.min(number('SEMANTIC_CACHE_THRESHOLD', 0.92), 1) },
  reasoning: {
    router: effort('REASONING_ROUTER', 'medium'),
    booking: effort('REASONING_BOOKING', 'low'),
    clarify: effort('REASONING_CLARIFY', 'low'),
    chitchat: effort('REASONING_CHITCHAT', 'none'),
    generation: effort('REASONING_GENERATION', 'none'),
  },
  localLlm: {
    temperature: Number(process.env.LOCAL_TEMPERATURE ?? 0) || 0,
    generation: { maxTokens: number('LOCAL_GENERATION_MAX_TOKENS', 600), repeatPenalty: number('LOCAL_REPEAT_PENALTY', 1.1) },
    maxTokens: {
      none: number('LOCAL_MAX_TOKENS_NONE', 1536),
      low: number('LOCAL_MAX_TOKENS_LOW', 2048),
      medium: number('LOCAL_MAX_TOKENS_MEDIUM', 3072),
    },
  },
} as const;
