import { env } from '../../src/config/env.js';

export const mutableEnv = env as unknown as Record<string, unknown>;
