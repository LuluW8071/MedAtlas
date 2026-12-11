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
  /** Gemini Decisions groundedness check on each knowledge-base answer; needs GEMINI_API_KEYS. */
  grounding: { enabled: true },
  refiner: { enabled: true },
  /** SEMANTIC_CACHE=false turns off the Redis semantic tier (reworded questions then always get a fresh answer); the exact-match Mongo cache stays on. */
  semanticCache: { enabled: flag('SEMANTIC_CACHE', true), threshold: Math.min(number('SEMANTIC_CACHE_THRESHOLD', 0.92), 1) },
  /** Reasoning level per LLM node (REASONING_<NODE> overrides). Grounding and reranking use Gemini Decisions, not the chat LLM. Utility calls (history summary, cache rewrite, follow-ups) use "none". */
  reasoning: {
    router: effort('REASONING_ROUTER', 'medium'),
    booking: effort('REASONING_BOOKING', 'low'),
    clarify: effort('REASONING_CLARIFY', 'low'),
    chitchat: effort('REASONING_CHITCHAT', 'none'),
    generation: effort('REASONING_GENERATION', 'none'),
  },
  /** Local llama-server only: sampling and the completion cap per reasoning level (reasoning tokens count toward the cap). */
  localLlm: {
    temperature: Number(process.env.LOCAL_TEMPERATURE ?? 0) || 0,
    maxTokens: {
      none: number('LOCAL_MAX_TOKENS_NONE', 1536),
      low: number('LOCAL_MAX_TOKENS_LOW', 2048),
      medium: number('LOCAL_MAX_TOKENS_MEDIUM', 3072),
    },
  },
} as const;
