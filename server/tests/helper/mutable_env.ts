import { env } from '../../src/config/env.js';

/** `env` is readonly in types; tests override single settings at runtime. */
export const mutableEnv = env as unknown as Record<string, unknown>;
