/** Gale extract eval: ingest assets/extracted_100/content.md into QDRANT_COLLECTION, ask 50 template questions (topic + section heading), report R@1/5/15 and MRR. Run from server/: QDRANT_COLLECTION=eval_gale bun scripts/gale_eval.ts [rerank]. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { logger } from '../src/config/logger.js';
import { parseKnowledgeBase, processKnowledgeBase } from '../src/service/chunker.js';
import { embedQuery } from '../src/service/clients/embedding_client.js';
import { mongoClient } from '../src/service/clients/mongo_client.js';
import { qdrant } from '../src/service/clients/qdrant_client.js';
import { getRedisClient } from '../src/service/clients/redis_client.js';
import { env } from '../src/config/env.js';
import { ingestChunks } from '../src/service/ingest.js';
import { rerank } from '../src/service/rerank.js';
import { hybridSearch } from '../src/service/retrieve.js';

const QUESTIONS = 50;
const POOL = 20;
const KS = [1, 5, 15];
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const markdown = readFileSync(here('../../assets/extracted_100/content.md'), 'utf8');
const questionsFile = here('../../assets/extracted_100/eval_questions.json');
const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Question = { question: string; topic: string; heading: string };

const TEMPLATES: Record<string, (topic: string) => string> = {
  definition: topic => `What is ${topic}?`,
  description: topic => `Can you describe ${topic} in detail?`,
  'causes and symptoms': topic => `What causes ${topic} and what are its symptoms?`,
  causes: topic => `What causes ${topic}?`,
  symptoms: topic => `What are the symptoms of ${topic}?`,
  diagnosis: topic => `How is ${topic} diagnosed?`,
  treatment: topic => `How is ${topic} treated?`,
  prognosis: topic => `What is the prognosis for ${topic}?`,
  prevention: topic => `How can ${topic} be prevented?`,
  purpose: topic => `What is the purpose of ${topic}?`,
  precautions: topic => `What precautions apply to ${topic}?`,
  risks: topic => `What are the risks of ${topic}?`,
  aftercare: topic => `What aftercare is needed after ${topic}?`,
  preparation: topic => `How do I prepare for ${topic}?`,
};

function buildQuestions(): Question[] {
  const candidates = parseKnowledgeBase(markdown).flatMap(topic => topic.sections
    .filter(section => section.wordCount >= 60 && TEMPLATES[section.heading.toLowerCase()])
    .map(section => ({ topic: topic.title, heading: section.heading.toLowerCase() })));
  const step = candidates.length / QUESTIONS;
  return Array.from({ length: Math.min(QUESTIONS, candidates.length) }, (_, i) => candidates[Math.floor(i * step)])
    .map(({ topic, heading }) => ({ question: TEMPLATES[heading](topic.toLowerCase()), topic, heading }));
}

async function main() {
  const withRerank = process.argv[2] === 'rerank';
  const questions: Question[] = existsSync(questionsFile) ? JSON.parse(readFileSync(questionsFile, 'utf8')) : buildQuestions();
  writeFileSync(questionsFile, `${JSON.stringify(questions, null, 2)}\n`);
  logger.info({ questions: questions.length }, 'questions ready');

  const chunks = processKnowledgeBase(markdown);
  const info = await qdrant.getCollection(env.qdrantCollection).catch(() => undefined);
  if (!info || (info.points_count ?? 0) < chunks.length) {
    await qdrant.deleteCollection(env.qdrantCollection).catch(() => undefined);
    const started = Date.now();
    await ingestChunks(chunks);
    logger.info({ chunks: chunks.length, seconds: Math.round((Date.now() - started) / 1000) }, 'ingested');
  }

  const ranks = { section: [] as number[], topic: [] as number[] };
  for (const { question, topic, heading } of questions) {
    const candidates = await hybridSearch(await embedQuery(question), question, POOL);
    const results = withRerank ? await rerank(question, candidates, Math.max(...KS)) : candidates;
    const found = results.slice(0, Math.max(...KS));
    ranks.section.push(found.findIndex(chunk => normalize(chunk.topic) === normalize(topic) && chunk.subheadings.includes(heading)) + 1);
    ranks.topic.push(found.findIndex(chunk => normalize(chunk.topic) === normalize(topic)) + 1);
    if (withRerank) await new Promise(resolve => setTimeout(resolve, 7000));
  }

  const recall = (list: number[], k: number) => list.filter(rank => rank > 0 && rank <= k).length / list.length;
  const mrr = (list: number[]) => list.reduce((sum, rank) => sum + (rank ? 1 / rank : 0), 0) / list.length;
  const report = (list: number[]) => ({ ...Object.fromEntries(KS.map(k => [`R@${k}`, recall(list, k).toFixed(3)])), MRR: mrr(list).toFixed(3) });
  console.log(JSON.stringify({ mode: withRerank ? 'hybrid+rerank' : 'hybrid', chunks: chunks.length, questions: questions.length, section: report(ranks.section), topic: report(ranks.topic) }, null, 2));
}

main()
  .catch(error => { logger.error({ err: error }, 'eval failed'); process.exitCode = 1; })
  .finally(async () => {
    await mongoClient.close().catch(() => undefined);
    (await getRedisClient().catch(() => undefined))?.disconnect?.();
  });
