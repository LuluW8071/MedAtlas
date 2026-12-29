import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

const TPM_LIMIT = 50_000;
const ROTATE_AT_TOKENS = TPM_LIMIT * 0.9;
const RPM_LIMIT = 200;
const RPD_LIMIT = 10_000;
const MINUTE_MS = 60_000;

interface KeyUsage { key: string; calls: Array<{ at: number; tokens: number }>; dayStart: number; dayCalls: number; cooldownUntil: number }
let keyUsage: KeyUsage[] = [];
let activeKey = 0;

export const DECISION_MODEL = 'gemini-decision-1';
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);
const windowOf = (usage: KeyUsage, now: number) => {
  usage.calls = usage.calls.filter(call => now - call.at < MINUTE_MS);
  return { tokens: usage.calls.reduce((sum, call) => sum + call.tokens, 0), requests: usage.calls.length };
};

async function pickKey(tokens: number): Promise<KeyUsage> {
  if (keyUsage.length !== env.geminiApiKeys.length) {
    keyUsage = env.geminiApiKeys.map(key => ({ key, calls: [], dayStart: Date.now(), dayCalls: 0, cooldownUntil: 0 }));
    activeKey = 0;
  }
  if (!keyUsage.length) throw new Error('GEMINI_API_KEYS not set');
  for (;;) {
    const now = Date.now();
    for (let step = 0; step < keyUsage.length; step++) {
      const index = (activeKey + step) % keyUsage.length;
      const usage = keyUsage[index];
      if (now - usage.dayStart >= 24 * 60 * MINUTE_MS) { usage.dayStart = now; usage.dayCalls = 0; }
      const { tokens: used, requests } = windowOf(usage, now);
      if (now >= usage.cooldownUntil && used + tokens <= ROTATE_AT_TOKENS && requests < RPM_LIMIT / 2 && usage.dayCalls < RPD_LIMIT) {
        activeKey = index;
        return usage;
      }
    }
    const frees = keyUsage.map(usage => Math.max(usage.cooldownUntil, (usage.calls[0]?.at ?? now) + MINUTE_MS));
    const waitMs = Math.min(Math.max(Math.min(...frees) - now, 250), MINUTE_MS);
    logger.warn({ waitMs }, 'all Gemini keys at their token budget; waiting');
    await new Promise(done => setTimeout(done, waitMs));
  }
}

export const rotateKey = () => { activeKey = (activeKey + 1) % Math.max(env.geminiApiKeys.length, 1); };

export async function decisions<Answer>(input: string, questions: Record<string, unknown>, tokens: number, onUsage?: (inputTokens: number) => void, model = DECISION_MODEL): Promise<Record<string, Answer>> {
  let lastError: unknown;
  for (let attempt = 0; attempt < Math.max(env.geminiApiKeys.length, 1) * 2; attempt++) {
    const usage = await pickKey(tokens);
    const started = Date.now();
    const call = { at: started, tokens };
    usage.calls.push(call);
    usage.dayCalls++;
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', {
        method: 'POST',
        headers: { 'x-goog-api-key': usage.key, 'content-type': 'application/json' },
        body: JSON.stringify({ model, input, questions }),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 429) usage.cooldownUntil = Date.now() + MINUTE_MS;
      if (!response.ok) throw new Error(`Gemini decisions returned ${response.status}`);
      const { answers, usage: counted } = await response.json() as { answers: Record<string, Answer>; usage?: { total_input_tokens?: number } };
      if (counted?.total_input_tokens !== undefined) { call.tokens = counted.total_input_tokens; onUsage?.(counted.total_input_tokens); }
      logger.debug({ key: keyUsage.indexOf(usage), ms: Date.now() - started, tokens }, 'gemini decision call');
      return answers;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
