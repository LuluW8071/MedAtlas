/** Rerank prompt eval on frozen candidates (scripts/rerank_eval_candidates.ts). Run from server/:
 *  bun scripts/rerank_eval.ts run --variant baseline --split dev --runs 3 [--strip none|passages|query|both] [--limit N=25 per split]
 *  bun scripts/rerank_eval.ts report <name> [<name> ...]      (names are run files in eval/rerank_runs/, first one is the reference)
 *  Runs are resumable: finished (run, query) pairs are skipped. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { decisions, estimateTokens } from '../src/service/gemini_decisions.js';
import { stripStopWords } from '../src/service/strip_stopwords.js';
import { VARIANTS } from './rerank_variants.js';

type Candidate = { id: string; text: string; topic: string };
type Query = { id: string; split: 'dev' | 'held'; query: string; difficulty: string; relevant: string[]; candidates: Candidate[] };
type Result = { scores: number[]; tokens: number; ms: number } | { error: string };
type RunFile = { variant: string; strip: string; split: string; runs: Array<Record<string, Result>> };

const [mode, ...argv] = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const dir = 'eval/rerank_runs';
// Quick eval: first N per split, taken round-robin across difficulties so every level is represented.
const QUICK = Number(flag('limit', '25'));
const load = (): Query[] => {
  const all = (JSON.parse(readFileSync('eval/rerank_eval.candidates.json', 'utf8')) as { queries: Query[] }).queries;
  return ['dev', 'held'].flatMap(split => {
    const groups = Object.values(Object.groupBy(all.filter(q => q.split === split), q => q.difficulty)) as Query[][];
    return Array.from({ length: Math.max(...groups.map(g => g.length)) }, (_, i) => groups.map(g => g[i]).filter(Boolean)).flat().slice(0, QUICK);
  });
};

async function run() {
  const variant = flag('variant', 'baseline');
  const strip = flag('strip', 'none');
  const split = flag('split', 'dev');
  const runs = Number(flag('runs', '3'));
  const queries = load().filter(q => q.split === split);
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/${flag('name', `${variant}.${strip}.${split}`)}.json`;
  const data: RunFile = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { variant, strip, split, runs: [] };
  const build = VARIANTS[variant];
  if (!build) throw new Error(`unknown variant ${variant}`);
  for (let r = 0; r < runs; r++) {
    data.runs[r] ??= {};
    for (const q of queries) {
      if (data.runs[r][q.id] && !('error' in data.runs[r][q.id])) continue;
      const candidates = q.candidates.map(c => ({ ...c, text: strip === 'passages' || strip === 'both' ? stripStopWords(c.text) : c.text }));
      const text = strip === 'query' || strip === 'both' ? stripStopWords(q.query) : q.query;
      const { input, questions } = build(text, candidates);
      let tokens = 0;
      const started = Date.now();
      try {
        const answers = await decisions<{ score: number }>(input, questions, estimateTokens(JSON.stringify(questions)) + estimateTokens(input), used => { tokens = used; });
        data.runs[r][q.id] = { scores: candidates.map((_, i) => answers[`c${i}`].score), tokens, ms: Date.now() - started };
      } catch (error) {
        data.runs[r][q.id] = { error: String(error) };
      }
      writeFileSync(file, JSON.stringify(data));
    }
    console.log(`run ${r + 1}/${runs} done`, file);
  }
}

// Production order: score desc, ties keep the fused (hybrid) order.
const rankOf = (scores: number[]) => scores.map((score, i) => ({ score, i })).sort((a, b) => b.score - a.score || a.i - b.i);
const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const sd = (values: number[]) => { const m = mean(values); return Math.sqrt(mean(values.map(v => (v - m) ** 2))); };

function kendall(a: number[], b: number[]) {
  let agree = 0, total = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { agree += Math.sign(a[i] - a[j]) === Math.sign(b[i] - b[j]) ? 1 : -1; total++; }
  return total ? agree / total : 1;
}

function report(names: string[]) {
  const K = 5, MIN_SCORE = 1.0; // production TOP_K and RERANK_MIN_SCORE
  const queries = new Map(load().map(q => [q.id, q]));
  const files = names.map(name => JSON.parse(readFileSync(`${dir}/${name}.json`, 'utf8')) as RunFile);
  const reference = files[0].runs[0];
  const rows: string[] = [];
  const orderChanges: Record<string, string[]> = {};
  for (const [n, file] of files.entries()) {
    const perRun = file.runs.map(run => {
      const m = { ndcg: [] as number[], mrr: [] as number[], recall: [] as number[], recallCut: [] as number[], top1: [] as number[], tau: [] as number[], agree: [] as number[], tokens: [] as number[], ms: [] as number[], errors: 0 };
      for (const [id, result] of Object.entries(run)) {
        if ('error' in result) { m.errors++; continue; }
        const q = queries.get(id);
        if (!q) continue; // outside the quick subset
        const relevant = new Set(q.relevant);
        const inCandidates = q.candidates.filter(c => relevant.has(c.id)).length;
        if (!inCandidates) continue; // retrieval missed it; nothing for the reranker to find
        const ranked = rankOf(result.scores);
        const gains = ranked.map(item => relevant.has(q.candidates[item.i].id) ? 1 : 0);
        const dcg = gains.slice(0, K).reduce((sum, g, i) => sum + g / Math.log2(i + 2), 0);
        const ideal = Array.from({ length: Math.min(inCandidates, K) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
        m.ndcg.push(dcg / ideal);
        m.mrr.push(gains.indexOf(1) === -1 ? 0 : 1 / (gains.indexOf(1) + 1));
        m.recall.push(gains.slice(0, K).reduce((a, b) => a + b, 0) / q.relevant.length);
        m.recallCut.push(ranked.slice(0, K).filter((item, i) => gains[i] && item.score >= MIN_SCORE).length / q.relevant.length);
        m.top1.push(gains[0]);
        m.tokens.push(result.tokens);
        m.ms.push(result.ms);
        const ref = reference[id];
        if (ref && !('error' in ref)) {
          m.tau.push(kendall(result.scores.map((s, i) => -rankOf(result.scores).findIndex(x => x.i === i)), ref.scores.map((s, i) => -rankOf(ref.scores).findIndex(x => x.i === i))));
          m.agree.push(rankOf(ref.scores)[0].i === ranked[0].i ? 1 : 0);
        }
      }
      return m;
    });
    const agg = (pick: (m: typeof perRun[number]) => number[]) => { const means = perRun.map(m => mean(pick(m))); return `${mean(means).toFixed(3)}±${sd(means).toFixed(3)}`; };
    rows.push(`| ${names[n]} | ${perRun[0].ndcg.length} | ${agg(m => m.ndcg)} | ${agg(m => m.mrr)} | ${agg(m => m.recall)} | ${agg(m => m.recallCut)} | ${agg(m => m.top1)} | ${agg(m => m.agree)} | ${agg(m => m.tau)} | ${Math.round(mean(perRun.map(m => mean(m.tokens))))} | ${Math.round(mean(perRun.map(m => mean(m.ms))))} | ${perRun.reduce((s, m) => s + m.errors, 0)} |`);
    // Top-5 order differences against run 0 of the first file, paired by run index (the raw-vs-raw row is the noise floor).
    if (n > 0 || files[0].runs.length > 1) {
      const changed = new Set<string>();
      file.runs.forEach((run, r) => {
        const base = files[0].runs[n > 0 ? r : 0];
        if (!base || (n === 0 && r === 0)) return;
        for (const [id, result] of Object.entries(run)) {
          const other = base[id];
          if ('error' in result || !other || 'error' in other) continue;
          const a = rankOf(result.scores).slice(0, K).map(x => x.i).join(), b = rankOf(other.scores).slice(0, K).map(x => x.i).join();
          if (a !== b) changed.add(id);
        }
      });
      orderChanges[names[n]] = [...changed];
    }
  }
  console.log('| run file | queries | nDCG@5 | MRR | recall@5 | recall@5 after cutoff | top-1 hit | top-1 agree w/ ref | Kendall tau vs ref | input tokens/query | ms/query | errors |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  rows.forEach(row => console.log(row));
  for (const [name, ids] of Object.entries(orderChanges)) console.log(`\ntop-5 order differs from reference in ${ids.length} query-runs-unique for ${name}: ${ids.join(' ')}`);
}

if (mode === 'run') await run();
else if (mode === 'report') report(argv);
else console.log('usage: run | report');
process.exit(0);
