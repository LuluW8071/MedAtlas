import { DIFFICULTIES, KS, type Aggregate, type EvalQuery, type EvalResults, type K, type ScoredQuery } from "./types";

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

export interface Validation {
  results?: EvalResults;
  errors: string[];
  warnings: string[];
}

export function validateResults(raw: unknown): Validation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObject(raw)) return { errors: ["File is not a JSON object."], warnings };
  if (raw.schemaVersion !== 1) errors.push("schemaVersion must be 1.");
  if (raw.kind !== "retrieval-eval-results") errors.push('kind must be "retrieval-eval-results" (upload the results JSON, not the dataset).');
  if (!isObject(raw.config)) errors.push("config is missing.");
  if (!Array.isArray(raw.queries) || raw.queries.length === 0) {
    errors.push("queries must be a non-empty array.");
    return { errors, warnings };
  }

  const ids = new Set<string>();
  const texts = new Set<string>();
  raw.queries.forEach((item, index) => {
    const label = `queries[${index}]`;
    if (!isObject(item)) return void errors.push(`${label} is not an object.`);
    for (const field of ["id", "query", "difficulty", "category", "topic", "answer"] as const) {
      if (typeof item[field] !== "string" || !item[field]) errors.push(`${label}.${field} must be a non-empty string.`);
    }
    if (!isStringArray(item.chunkIds) || item.chunkIds.length === 0) errors.push(`${label}.chunkIds must list at least one chunk id.`);
    if (!isStringArray(item.docIds)) errors.push(`${label}.docIds must be an array of strings.`);
    if (!Array.isArray(item.expected) || !Array.isArray(item.retrieved)) return void errors.push(`${label} needs expected[] and retrieved[].`);

    if (typeof item.id === "string") {
      if (ids.has(item.id)) errors.push(`Duplicate query id ${item.id}.`);
      ids.add(item.id);
    }
    if (typeof item.query === "string") {
      if (texts.has(norm(item.query))) errors.push(`Duplicate query text at ${label}.`);
      texts.add(norm(item.query));
    }
    if (isStringArray(item.chunkIds)) {
      const expectedIds = new Set((item.expected as { chunkId?: string }[]).map(expected => expected.chunkId));
      for (const chunkId of item.chunkIds) {
        if (!expectedIds.has(chunkId)) errors.push(`${label}: ground-truth chunk ${chunkId} has no expected[] entry.`);
      }
    }
    (item.retrieved as { rank?: number; chunkId?: string }[]).forEach((hit, i) => {
      if (typeof hit.chunkId !== "string" || hit.rank !== i + 1) errors.push(`${label}.retrieved[${i}] must have a chunkId and rank ${i + 1}.`);
    });
    const retrievedIds = (item.retrieved as { chunkId?: string }[]).map(hit => hit.chunkId);
    if (new Set(retrievedIds).size !== retrievedIds.length) warnings.push(`${label} retrieved the same chunk twice.`);
  });

  return { results: errors.length ? undefined : (raw as unknown as EvalResults), errors: errors.slice(0, 25), warnings: warnings.slice(0, 10) };
}

export function scoreQuery(q: EvalQuery): ScoredQuery {
  const retrievedIds = q.retrieved.map(hit => hit.chunkId);
  const ranks = q.chunkIds.map(chunkId => retrievedIds.indexOf(chunkId) + 1);
  const found = ranks.filter(rank => rank > 0);
  const firstRank = found.length ? Math.min(...found) : 0;
  const recall = {} as Record<K, number>;
  const mrr = {} as Record<K, number>;
  const hit = {} as Record<K, boolean>;
  for (const k of KS) {
    const inTop = ranks.filter(rank => rank > 0 && rank <= k).length;
    recall[k] = inTop / q.chunkIds.length;
    mrr[k] = firstRank > 0 && firstRank <= k ? 1 / firstRank : 0;
    hit[k] = inTop > 0;
  }
  const status = found.length === q.chunkIds.length ? "hit" : found.length > 0 ? "partial" : "miss";
  const expectedTopics = new Set(q.expected.map(chunk => norm(chunk.topic)));
  const failure = status === "hit" ? undefined : status === "partial" ? "partial_multi" : q.retrieved.some(hit => expectedTopics.has(norm(hit.topic))) ? "wrong_section" : "topic_miss";
  return { q, ranks, firstRank, recall, mrr, hit, status, failure, multi: q.chunkIds.length > 1 };
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

export function aggregate(items: ScoredQuery[]): Aggregate {
  const pick = <T,>(read: (item: ScoredQuery, k: K) => T, convert: (value: T) => number) =>
    Object.fromEntries(KS.map(k => [k, mean(items.map(item => convert(read(item, k))))])) as Record<K, number>;
  return {
    n: items.length,
    recall: pick((item, k) => item.recall[k], value => value),
    mrr: pick((item, k) => item.mrr[k], value => value),
    hitRate: pick((item, k) => item.hit[k], value => (value ? 1 : 0)),
  };
}

export function groupBy(items: ScoredQuery[], key: (item: ScoredQuery) => string[]): Record<string, Aggregate> {
  const groups = new Map<string, ScoredQuery[]>();
  for (const item of items) for (const name of Array.from(new Set(key(item)))) groups.set(name, [...(groups.get(name) ?? []), item]);
  return Object.fromEntries(Array.from(groups, ([name, list]) => [name, aggregate(list)]));
}

export const orderDifficulties = (names: string[]) =>
  [...names].sort((a, b) => (DIFFICULTIES as readonly string[]).indexOf(a) - (DIFFICULTIES as readonly string[]).indexOf(b));

export function integrityMismatches(items: ScoredQuery[]): number {
  return items.filter(({ q, recall, mrr }) => {
    const stored = q.metrics;
    if (!stored) return false;
    return KS.some(k => !stored[k] || Math.abs(stored[k].recall - recall[k]) > 1e-9 || Math.abs(stored[k].mrr - mrr[k]) > 1e-9);
  }).length;
}
