import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import { mutableEnv } from './helper/mutable_env.js';
import { decisions } from '../src/service/gemini_decisions.js';
import { rerank } from '../src/service/rerank.js';
import type { RetrievedChunk } from '../src/service/retrieve.js';

const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

const chunk = (id: string): RetrievedChunk => ({ id, score: 0, text: `text ${id}`, topic: 'Topic', subheadings: [], parts: 1 });
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

/** Replace fetch with a scripted sequence; every call is recorded with the API key it used. */
function script(...responses: Response[]) {
  const keys: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    keys.push((init?.headers as Record<string, string>)['x-goog-api-key']);
    return responses[Math.min(keys.length - 1, responses.length - 1)].clone();
  }) as typeof fetch;
  return keys;
}

test('decisions rotates to the next key after a 429', async () => {
  mutableEnv.geminiApiKeys = ['key-a', 'key-b'];
  const keys = script(reply(429), reply(200, { answers: { q: { score: 3 } } }));
  const answers = await decisions<{ score: number }>('input', { q: { type: 'score' } }, 100);
  assert.equal(answers.q.score, 3);
  assert.deepEqual(keys, ['key-a', 'key-b']);
});

test('decisions throws once every attempt fails', async () => {
  mutableEnv.geminiApiKeys = ['key-c'];
  script(reply(500));
  await assert.rejects(decisions('input', { q: { type: 'score' } }, 100), /returned 500/);
});

test('gemini rerank sorts by score, keeps fused order on ties, and drops chunks below the cutoff', async () => {
  Object.assign(mutableEnv, { reranker: 'gemini', geminiApiKeys: ['key-d'], rerankMinScore: 1 });
  script(reply(200, { answers: { c0: { score: 0.4 }, c1: { score: 3.1 }, c2: { score: 2 }, c3: { score: 2 }, c4: { score: 0.9 } } }));
  const out = await rerank('q', ['a', 'b', 'c', 'd', 'e'].map(chunk), 5);
  assert.deepEqual(out.map(c => c.id), ['b', 'c', 'd']);
  assert.deepEqual(out.map(c => c.score), [3.1, 2, 2]);
});

test('a cutoff of 0 keeps every reranked chunk, and topN still caps the list', async () => {
  Object.assign(mutableEnv, { reranker: 'gemini', geminiApiKeys: ['key-e'], rerankMinScore: 0 });
  script(reply(200, { answers: { c0: { score: 0.1 }, c1: { score: 0.2 }, c2: { score: 0.3 } } }));
  const out = await rerank('q', ['a', 'b', 'c'].map(chunk), 2);
  assert.deepEqual(out.map(c => c.id), ['c', 'b']);
});

test('every chunk below the cutoff leaves no evidence', async () => {
  Object.assign(mutableEnv, { reranker: 'gemini', geminiApiKeys: ['key-f'], rerankMinScore: 1 });
  script(reply(200, { answers: { c0: { score: 0.2 }, c1: { score: 0.5 } } }));
  assert.deepEqual(await rerank('tell me a joke', ['a', 'b'].map(chunk), 5), []);
});

test('a failed gemini rerank falls back to the fused order without applying the cutoff', async () => {
  Object.assign(mutableEnv, { reranker: 'gemini', geminiApiKeys: ['key-g'], rerankMinScore: 1 });
  script(reply(500));
  const out = await rerank('q', ['a', 'b', 'c'].map(chunk), 2);
  assert.deepEqual(out.map(c => c.id), ['a', 'b']);
});
