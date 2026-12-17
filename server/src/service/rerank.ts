/** Cohere or Gemini Decisions reranking over fused hybrid candidates. */
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { decisions, estimateTokens } from './gemini_decisions.js';
import { stripStopWords } from './strip_stopwords.js';
import type { RetrievedChunk } from './retrieve.js';

const RELEVANCE_LEVELS = [
  'Unrelated: does not address the question.',
  'Same general topic but does not help answer the question.',
  'Partly answers the question or gives only background.',
  'Mostly answers the question.',
  'Directly and fully answers the question.',
];
/** Scoring sees stopword-stripped text (~17% fewer tokens, same top-5 hit rate in eval); callers keep the original chunks. One Decisions call scoring every candidate 0-4 against the query. */
async function geminiScores(query: string, candidates: RetrievedChunk[]): Promise<number[]> {
  const questions = Object.fromEntries(candidates.map((chunk, i) => [`c${i}`, {
    type: 'score',
    instructions: `Question: ${query}\n\nPassage (topic: ${chunk.topic}):\n${stripStopWords(chunk.text)}\n\nHow well does this passage answer the question?`,
    criteria: RELEVANCE_LEVELS,
  }]));
  const answers = await decisions<{ score: number }>(query, questions, estimateTokens(JSON.stringify(questions)) + estimateTokens(query));
  return candidates.map((_, i) => answers[`c${i}`].score);
}

/** Rerank with the configured reranker; on failure keep fused order so chat stays available. */
export async function rerank(query: string, candidates: RetrievedChunk[], topN: number): Promise<RetrievedChunk[]> {
  if (candidates.length === 0) return [];
  if (env.reranker === 'gemini') {
    try {
      const scores = await geminiScores(query, candidates);
      return candidates
        .map((chunk, i) => ({ ...chunk, score: scores[i], fused: i }))
        .sort((a, b) => b.score - a.score || a.fused - b.fused)
        .slice(0, topN)
        .filter(chunk => chunk.score >= env.rerankMinScore)
        .map(({ fused: _fused, ...chunk }) => chunk);
    } catch (error) {
      logger.warn({ err: error }, 'Gemini rerank failed; using fused order');
      return candidates.slice(0, topN);
    }
  }
  if (!env.cohereApiKey) {
    logger.warn('COHERE_API_KEY not set; skipping rerank');
    return candidates.slice(0, topN);
  }

  try {
    const response = await fetch('https://api.cohere.com/v2/rerank', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.cohereApiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.cohereRerankModel,
        query,
        documents: candidates.map(chunk => `${chunk.topic}\n${chunk.text}`),
        top_n: topN,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Cohere rerank returned ${response.status}`);

    const { results } = await response.json() as { results: Array<{ index: number; relevance_score: number }> };
    return results.map(({ index, relevance_score }) => ({ ...candidates[index], score: relevance_score }));
  } catch (error) {
    logger.warn({ err: error }, 'Cohere rerank failed; using fused order');
    return candidates.slice(0, topN);
  }
}
