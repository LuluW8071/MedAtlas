import { env } from '../../config/env.js';
import { searchableText } from './qdrant_client.js';

const MAX_INPUT_TOKENS = env.embeddingMaxTokens;

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${env.embeddingUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Embedding server ${path} returned ${response.status}`);
  return response.json() as Promise<T>;
}

const SAFE_CHARS = MAX_INPUT_TOKENS;

export async function countTokens(text: string): Promise<number> {
  const { tokens } = await post<{ tokens: number[] }>('/tokenize', { content: text, add_special: true });
  return tokens.length;
}

async function fitContext(text: string): Promise<string> {
  if (text.length <= SAFE_CHARS) return text;
  const { tokens } = await post<{ tokens: number[] }>('/tokenize', { content: text, add_special: true });
  if (tokens.length <= MAX_INPUT_TOKENS) return text;
  const { content } = await post<{ content: string }>('/detokenize', { tokens: tokens.slice(0, MAX_INPUT_TOKENS) });
  return content;
}

export async function embedBatch(contents: string[], prefix = env.embeddingDocPrefix): Promise<number[][]> {
  const input = await Promise.all(contents.map(content => fitContext(prefix + searchableText(content))));
  const { data } = await post<{ data: Array<{ index: number; embedding: number[] }> }>(
    '/v1/embeddings', { model: env.embeddingModel, input },
  );
  if (data.length !== contents.length) throw new Error('Embedding server returned a wrong vector count');
  return data.sort((a, b) => a.index - b.index).map(item => shrink(item.embedding));
}

function shrink(vector: number[]): number[] {
  if (vector.length <= env.embeddingDimensions) return vector;
  const cut = vector.slice(0, env.embeddingDimensions);
  const norm = Math.hypot(...cut) || 1;
  return cut.map(value => value / norm);
}

export async function embedQuery(query: string): Promise<number[]> {
  return (await embedBatch([query], env.embeddingQueryPrefix))[0];
}
