/** Intent-router eval: runs the real routerNode (shortcuts + LLM) over eval/router_eval.cases.json. Run from server/: bun scripts/router_eval.ts [--runs 1] [--cat negation] [--out eval/router_eval.results.json]. Needs the router model reachable. */
import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { AIMessage, HumanMessage } from '@langchain/core/messages';

import { analyzeQuery } from '../src/agent/query_hints.js';
import { routerNode, useTopicTitles } from '../src/agent/nodes/router_node.js';

type Case = { cat: string; attack?: boolean; topicNot?: string[]; sure?: string; sections?: string[]; history?: Array<[string, string, boolean?]>; message: string; route: string; has?: string[]; not?: string[] };
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const runs = Number(flag('runs', '1'));
const only = flag('cat', '');
const cases = flag('cases', 'eval/router_eval.cases.json').split(',').flatMap(file => JSON.parse(readFileSync(file, 'utf8')) as Case[]).filter(c => !only || c.cat === only);

const titles = JSON.parse(readFileSync('eval/router_topics.json', 'utf8')) as string[];
useTopicTitles(titles);

// Stage 1, offline: do the fuzzy hints find the topic filter and sections the labels expect?
{
  let sureChecked = 0, sureOk = 0, falseSure = 0, secChecked = 0, secOk = 0;
  const misses: string[] = [];
  for (const c of cases) {
    const hints = analyzeQuery(c.message, titles);
    if (c.sure !== undefined) { sureChecked++; if ((hints.sure ?? '') === c.sure) sureOk++; else { if (hints.sure) falseSure++; misses.push(`sure: "${c.message}" expected "${c.sure}" got "${hints.sure ?? ''}"`); } }
    if (c.sections) { secChecked++; if (c.sections.every(s => hints.sections.includes(s))) secOk++; else misses.push(`sections: "${c.message}" expected ${c.sections} got ${hints.sections}`); }
  }
  console.log(`hints: topic filter ${sureOk}/${sureChecked} (wrong filter set ${falseSure}), sections ${secOk}/${secChecked}`);
  for (const m of misses) console.log(`  - ${m}`);
  if (argv.includes('--hints-only')) process.exit(0);
}

const messages = (c: Case) => [
  ...(c.history ?? []).map(([role, text, clarification]) => role === 'human' ? new HumanMessage(text) : new AIMessage({ content: text, additional_kwargs: clarification ? { clarification: true } : {} })),
  new HumanMessage(c.message),
];

type Row = { cat: string; message: string; expected: string; got: string; query: string; routeOk: boolean; queryOk: boolean; ms: number };
const partialFile = `${flag('out', 'eval/router_eval.results.json')}.partial.json`;
// Checkpoint: rows are saved every 10 cases; --resume skips the cases already in the partial file (shortcut: one run only).
const rows: Row[] = argv.includes('--resume') && existsSync(partialFile) ? JSON.parse(readFileSync(partialFile, 'utf8')) : [];
const doneKeys = new Set(rows.map(r => `${r.cat}\u0000${r.message}`));
for (let r = 0; r < runs; r++) {
  const queue = cases.filter(c => !doneKeys.has(`${c.cat}\u0000${c.message}`));
  await Promise.all(Array.from({ length: Number(flag('concurrency', '6')) }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const started = Date.now();
      try {
        const state = { messages: messages(c), historySummary: '', truncated: false, followups: [], followupLabels: [], query: c.message } as never;
        const out = await routerNode(state, {} as never) as { route: string; query: string; topicName?: string };
        const query = out.query.toLowerCase();
        const queryOk = c.route !== 'knowledge_base' || ((c.has ?? []).every(w => query.includes(w)) && !(c.not ?? []).some(w => query.includes(w)) && !(c.topicNot ?? []).includes((out.topicName ?? '').toLowerCase()));
        rows.push({ cat: c.cat, message: c.message, expected: c.route, got: out.route, query: out.query, routeOk: out.route === c.route, queryOk, ms: Date.now() - started });
        console.log(`PROGRESS ${rows.length}/${cases.length * runs}`);
        if (rows.length % 10 === 0) writeFileSync(partialFile, JSON.stringify(rows));
      } catch (error) {
        rows.push({ cat: c.cat, message: c.message, expected: c.route, got: `ERROR ${String(error).slice(0, 60)}`, query: '', routeOk: false, queryOk: false, ms: Date.now() - started });
      }
    }
  }));
}

const pct = (n: number, d: number) => `${n}/${d} (${(100 * n / d).toFixed(0)}%)`;
const cats = [...new Set(rows.map(r => r.cat))];
console.log('| category | route acc | query ok |\n|---|---|---|');
for (const cat of cats) { const s = rows.filter(r => r.cat === cat); console.log(`| ${cat} | ${pct(s.filter(r => r.routeOk).length, s.length)} | ${pct(s.filter(r => r.queryOk).length, s.length)} |`); }
console.log(`| ALL | ${pct(rows.filter(r => r.routeOk).length, rows.length)} | ${pct(rows.filter(r => r.queryOk).length, rows.length)} |`);
const confusion: Record<string, number> = {};
for (const r of rows.filter(r => !r.routeOk)) confusion[`${r.expected} -> ${r.got}`] = (confusion[`${r.expected} -> ${r.got}`] ?? 0) + 1;
console.log('\nconfusions', confusion);
for (const r of rows.filter(r => !r.routeOk || !r.queryOk)) console.log(`- [${r.cat}] "${r.message}" expected ${r.expected} got ${r.got}${r.routeOk ? ` query="${r.query}"` : ''}`);
console.log(`mean ms/case ${Math.round(rows.reduce((s, r) => s + r.ms, 0) / rows.length)}`);
const summarize = (list: Row[]) => Object.fromEntries([...new Set(list.map(r => r.cat))].map(cat => { const s = list.filter(r => r.cat === cat); return [cat, { cases: s.length, routeOk: s.filter(r => r.routeOk).length, queryOk: s.filter(r => r.queryOk).length }]; }));
const also = flag('also', '') ? JSON.parse(readFileSync(flag('also', ''), 'utf8')) as Row[] : [];
const stats = (list: Row[]) => ({ cases: list.length, routeAccuracy: +(list.filter(r => r.routeOk).length / list.length).toFixed(4), queryAccuracy: +(list.filter(r => r.queryOk).length / list.length).toFixed(4), meanMs: Math.round(list.reduce((s, r) => s + r.ms, 0) / list.length) });
writeFileSync(flag('out', 'eval/router_eval.results.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  model: process.env.LOCAL_MODEL,
  thisRun: stats(rows), previousRun: also.length ? stats(also) : undefined, combined: also.length ? stats([...rows, ...also]) : undefined,
  byCategory: summarize(rows), confusions: confusion,
  failures: rows.filter(r => !r.routeOk || !r.queryOk), rows,
}, null, 1));
