/** Build the versioned retrieval eval dataset from the live Qdrant index. Run from server/: bun scripts/eval_dataset_build.ts [--out eval/gale_eval_v1.dataset.json] [--scale 1]. Needs the local LLM (MODEL=local) reachable. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { messageText } from '../src/agent/message_text.js';
import { generationModel } from '../src/agent/model.js';
import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import { qdrant } from '../src/service/clients/qdrant_client.js';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? fallback : argv[index + 1];
};
const outFile = resolve(flag('out', 'eval/gale_eval_v1.dataset.json'));
const scale = Number(flag('scale', '1'));
const SEED = 20261208;
const CONCURRENCY = 3;
const DATASET_VERSION = 'gale-v1';

type Chunk = { id: string; text: string; topic: string; subheadings: string[]; pageStart?: number; pageEnd?: number; document?: string };
type Difficulty = 'easy' | 'medium' | 'hard' | 'variational' | 'combined';
type Evidence = { chunkId: string; quote: string };
export type DatasetQuery = {
  id: string;
  query: string;
  difficulty: Difficulty;
  category: string;
  topic: string;
  docIds: string[];
  chunkIds: string[];
  pages: number[];
  answer: string;
  evidence: Evidence[];
  metadata: Record<string, unknown>;
};

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (text: string) => text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/^#+ .*$/gm, '').replace(/\s+/g, ' ').trim();

function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = rng(SEED);
const shuffle = <T,>(items: T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const CATEGORY_BY_HEADING: Array<[RegExp, string]> = [
  [/definition/, 'definition'],
  [/symptom/, 'symptoms'],
  [/cause/, 'causes'],
  [/diagnos/, 'diagnosis'],
  [/treatment|therap/, 'treatment'],
  [/prevention/, 'prevention'],
  [/prognosis/, 'prognosis'],
  [/description/, 'description'],
  [/purpose|preparation|aftercare|risks|results|precaution|dosage|side effects|interactions/, 'procedure_or_drug'],
];
const categoryOf = (chunk: Chunk) => CATEGORY_BY_HEADING.find(([pattern]) => pattern.test(chunk.subheadings[0] ?? ''))?.[1] ?? 'other';

async function loadChunks(): Promise<Chunk[]> {
  const chunks: Chunk[] = [];
  let offset: string | number | Record<string, unknown> | null | undefined;
  do {
    const page = await qdrant.scroll(env.qdrantCollection, { limit: 500, offset, with_payload: true, with_vector: false });
    for (const point of page.points) {
      const payload = point.payload as Record<string, unknown>;
      chunks.push({
        id: String(point.id),
        text: String(payload.text ?? ''),
        topic: String(payload.topic ?? ''),
        subheadings: (payload.subheadings as string[] | undefined) ?? [],
        pageStart: payload.pageStart as number | undefined,
        pageEnd: payload.pageEnd as number | undefined,
        document: payload.document as string | undefined,
      });
    }
    offset = page.next_page_offset as typeof offset;
  } while (offset !== null && offset !== undefined);
  return chunks.sort((a, b) => a.id.localeCompare(b.id));
}

const usable = (chunk: Chunk) => {
  const text = clean(chunk.text);
  return text.length >= 450 && text.length <= 1900 && !chunk.subheadings.some(heading => /key terms/.test(heading)) && /[a-z]/.test(text)
    && (text.match(/[A-Za-z ]/g)?.length ?? 0) / text.length > 0.85;
};

type Spec = { difficulty: Difficulty; category: string; chunks: Chunk[]; instruction: string; original?: DatasetQuery };

function prompt(spec: Spec): string {
  const blocks = spec.chunks.map((chunk, i) => `[Passage ${i + 1}] (topic: ${chunk.topic})\n${clean(chunk.text).slice(0, 1700)}`).join('\n\n');
  const quotes = spec.chunks.map((_, i) => `EVIDENCE${i + 1}: <exact words copied from Passage ${i + 1}, 6 to 25 words>`).join('\n');
  return `You write evaluation questions for a medical search engine.\n\n${blocks}\n\n${spec.instruction}\n\nRules: the question must be answerable from the passage(s) alone, written the way a real person would type it, one sentence or two short ones, no mention of "passage" or "text".\nReply in exactly this format and nothing else:\nQUESTION: <question>\nANSWER: <the key facts, 1-2 sentences, taken from the passage(s)>\n${quotes}`;
}

const INSTRUCTIONS: Record<string, (chunks: Chunk[], original?: DatasetQuery) => string> = {
  easy: ([chunk]) => `Write one clear, direct question about this passage. You may name the condition, procedure or drug ("${chunk.topic}").`,
  situational: () => `Write one realistic situational question in the first person, as a worried patient would, describing their symptoms or situation. Do NOT name the medical condition, drug or procedure the passage is about.`,
  multi_hop: () => `Write one question that needs facts from BOTH passages to answer fully (for example a cause plus its treatment). Do not name the condition.`,
  lay_terminology: () => `Write one question using plain everyday words only, as someone with no medical training would, avoiding the technical terms used in the passage and not naming the condition.`,
  paraphrase: (_, original) => `An existing question for this passage is: "${original?.query}". Rewrite it as a differently worded question with the same meaning: new vocabulary, different sentence structure, possibly informal. It must not be a copy.`,
  combined: () => `Write one realistic question from a person whose situation involves BOTH passages' subjects together (for example a person with one condition asking about another, or comparing two). The answer needs facts from both passages. Do not name the conditions if you can avoid it.`,
};

async function generate(spec: Spec, key: string): Promise<DatasetQuery | undefined> {
  const reply = messageText(await generationModel.invoke([{ role: 'user', content: prompt({ ...spec, instruction: INSTRUCTIONS[key](spec.chunks, spec.original) }) }]));
  if (process.env.DEBUG_GEN) logger.info({ reply }, 'reply');
  const query = reply.match(/QUESTION:\s*(.+)/i)?.[1]?.trim().replace(/^["“]|["”]$/g, '');
  const answer = reply.match(/ANSWER:\s*(.+)/i)?.[1]?.trim();
  const evidence: Evidence[] = spec.chunks.map((chunk, i) => ({ chunkId: chunk.id, quote: (reply.match(new RegExp(`EVIDENCE${i + 1}:\\s*(.+)`, 'i'))?.[1] ?? '').trim().replace(/^["“]|["”]$/g, '') }));
  if (!query || !answer || query.length < 15 || query.length > 300) return undefined;
  if (evidence.some((item, i) => item.quote.length < 15 || !normalize(clean(spec.chunks[i].text)).includes(normalize(item.quote).slice(0, 50)))) return undefined;
  if (spec.difficulty !== 'easy' && spec.difficulty !== 'variational' && spec.chunks.some(chunk => normalize(query).includes(normalize(chunk.topic)))) return undefined;
  if (/\b(passage|the text|this text)\b/i.test(query)) return undefined;
  if (spec.original && normalize(query) === normalize(spec.original.query)) return undefined;

  const chunkIds = spec.chunks.map(chunk => chunk.id);
  const pages = [...new Set(spec.chunks.flatMap(chunk => chunk.pageStart === undefined ? [] : Array.from({ length: (chunk.pageEnd ?? chunk.pageStart) - chunk.pageStart + 1 }, (_, i) => chunk.pageStart! + i)))].sort((a, b) => a - b);
  const id = `q-${spec.difficulty.slice(0, 3)}-${createHash('sha1').update(`${DATASET_VERSION}|${spec.difficulty}|${spec.category}|${chunkIds.join(',')}|${spec.original?.id ?? ''}`).digest('hex').slice(0, 10)}`;
  return {
    id,
    query,
    difficulty: spec.difficulty,
    category: spec.category,
    topic: spec.chunks[0].topic,
    docIds: [...new Set(spec.chunks.map(chunk => chunk.document ?? 'unknown'))],
    chunkIds,
    pages,
    answer,
    evidence,
    metadata: {
      topics: spec.chunks.map(chunk => chunk.topic),
      subheadings: spec.chunks.map(chunk => chunk.subheadings),
      pageRanges: spec.chunks.map(chunk => [chunk.pageStart ?? null, chunk.pageEnd ?? null]),
      ...(spec.original ? { variantOf: spec.original.id } : {}),
    },
  };
}

async function main() {
  mkdirSync(dirname(outFile), { recursive: true });
  const chunks = (await loadChunks()).filter(usable);
  logger.info({ usable: chunks.length }, 'chunks loaded');
  const byTopic = new Map<string, Chunk[]>();
  for (const chunk of chunks) byTopic.set(chunk.topic, [...(byTopic.get(chunk.topic) ?? []), chunk]);

  const used = new Set<string>();
  const take = (predicate: (chunk: Chunk) => boolean): Chunk | undefined => {
    const found = shuffleCache.find(chunk => !used.has(chunk.id) && predicate(chunk));
    if (found) used.add(found.id);
    return found;
  };
  const shuffleCache = shuffle(chunks);
  const SYMPTOM_LIKE = /symptom|diagnos|treatment|cause|description/;

  const existing: DatasetQuery[] = existsSync(outFile) ? (JSON.parse(readFileSync(outFile, 'utf8')) as { queries: DatasetQuery[] }).queries : [];
  const queries = new Map(existing.map(query => [query.id, query]));
  const targets = { easy: Math.round(200 * scale), medium: Math.round(100 * scale), hardMultiHop: Math.round(25 * scale), hardLay: Math.round(25 * scale), variational: Math.round(50 * scale), combined: Math.round(50 * scale) };

  const have = (difficulty: Difficulty, category?: string) => [...queries.values()].filter(query => query.difficulty === difficulty && (!category || query.category === category)).length;
  const seenQueries = new Set([...queries.values()].map(query => normalize(query.query)));

  async function run(label: string, count: number, make: () => Spec | undefined, key: string, current: () => number) {
    let failures = 0;
    while (current() < count && failures < count * 8) {
      const batch = Array.from({ length: Math.min(CONCURRENCY, count - current()) }, make).filter((spec): spec is Spec => spec !== undefined);
      if (batch.length === 0) break;
      const results = await Promise.all(batch.map(spec => generate(spec, key).catch(error => { logger.warn({ err: error }, 'generation failed'); return undefined; })));
      for (const result of results) {
        if (!result || seenQueries.has(normalize(result.query)) || queries.has(result.id)) { failures++; continue; }
        seenQueries.add(normalize(result.query));
        queries.set(result.id, result);
      }
      logger.info({ label, done: current(), of: count, failures }, 'progress');
      save();
    }
  }
  const save = () => writeFileSync(outFile, `${JSON.stringify({ schemaVersion: 1, datasetVersion: DATASET_VERSION, createdAt: new Date().toISOString(), collection: env.qdrantCollection, seed: SEED, counts: countsOf([...queries.values()]), queries: [...queries.values()] }, null, 2)}\n`);
  const countsOf = (list: DatasetQuery[]) => list.reduce<Record<string, number>>((acc, query) => ({ ...acc, [query.difficulty]: (acc[query.difficulty] ?? 0) + 1 }), {});

  await run('easy', targets.easy, () => { const chunk = take(() => true); return chunk && { difficulty: 'easy', category: categoryOf(chunk), chunks: [chunk], instruction: '' }; }, 'easy', () => have('easy'));
  await run('medium', targets.medium, () => { const chunk = take(c => SYMPTOM_LIKE.test(c.subheadings[0] ?? '')); return chunk && { difficulty: 'medium', category: 'situational_symptom', chunks: [chunk], instruction: '' }; }, 'situational', () => have('medium'));
  await run('hard multi-hop', targets.hardMultiHop, () => {
    const first = take(c => (byTopic.get(c.topic)?.length ?? 0) > 1);
    if (!first) return undefined;
    const second = (byTopic.get(first.topic) ?? []).find(c => c.id !== first.id && !used.has(c.id) && c.subheadings[0] !== first.subheadings[0]);
    if (!second) return undefined;
    used.add(second.id);
    return { difficulty: 'hard', category: 'multi_hop', chunks: [first, second], instruction: '' };
  }, 'multi_hop', () => have('hard', 'multi_hop'));
  await run('hard lay terminology', targets.hardLay, () => { const chunk = take(c => SYMPTOM_LIKE.test(c.subheadings[0] ?? '')); return chunk && { difficulty: 'hard', category: 'lay_terminology', chunks: [chunk], instruction: '' }; }, 'lay_terminology', () => have('hard', 'lay_terminology'));
  await run('combined', targets.combined, () => {
    const first = take(() => true);
    if (!first) return undefined;
    const second = take(c => c.topic !== first.topic && (c.document !== first.document || Math.abs((c.pageStart ?? 0) - (first.pageStart ?? 0)) > 300));
    return second && { difficulty: 'combined', category: 'multi_topic', chunks: [first, second], instruction: '' };
  }, 'combined', () => have('combined'));

  const easyPool = [...queries.values()].filter(query => query.difficulty === 'easy' || query.difficulty === 'medium');
  const variantsOf = new Set([...queries.values()].map(query => query.metadata.variantOf));
  const byId = new Map(chunks.map(chunk => [chunk.id, chunk]));
  const originals = shuffle(easyPool.filter(query => !variantsOf.has(query.id)));
  await run('variational', targets.variational, () => {
    const original = originals.pop();
    const chunk = original && byId.get(original.chunkIds[0]);
    return original && chunk && { difficulty: 'variational', category: 'paraphrase', chunks: [chunk], instruction: '', original };
  }, 'paraphrase', () => have('variational'));

  save();
  logger.info({ counts: countsOf([...queries.values()]), out: outFile }, 'dataset written');
}

main().catch(error => { logger.error({ err: error }, 'dataset build failed'); process.exitCode = 1; });
