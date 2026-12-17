/** RAG query check: router rewrite -> hybrid+rerank retrieval, for knowledge_base cases of eval/router_eval.cases*.json that list expected terms (`has`). Reports whether the rewritten query holds them and whether the top-5 chunks (topic or text) do. Run from server/: bun scripts/rag_query_eval.ts [--limit 60] [--out file]. Needs router LLM, embedder, Qdrant. */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';

import { AIMessage, HumanMessage } from '@langchain/core/messages';

import { routerNode, useTopicTitles } from '../src/agent/nodes/router_node.js';
import { retrieveChunks } from '../src/service/retrieve.js';

type Case = { cat: string; history?: Array<[string, string]>; message: string; route: string; has?: string[] };
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const all = ['cases', 'cases.wide'].flatMap(f => JSON.parse(readFileSync(`eval/router_eval.${f}.json`, 'utf8')) as Case[]).filter(c => c.route === 'knowledge_base' && c.has?.length);
// Spread over categories, history cases first: those are where the rewrite matters.
const byCat = Object.values(Object.groupBy(all, c => c.cat)) as Case[][];
const picked = Array.from({ length: 20 }, (_, i) => byCat.map(g => g[i]).filter(Boolean)).flat().slice(0, Number(flag('limit', '60')));
useTopicTitles(JSON.parse(readFileSync('eval/router_topics.json', 'utf8')));

const rows = [];
for (const c of picked) {
  const messages = [...(c.history ?? []).map(([role, text]) => role === 'human' ? new HumanMessage(text) : new AIMessage(text)), new HumanMessage(c.message)];
  const out = await routerNode({ messages, historySummary: '', truncated: false, followups: [], followupLabels: [], query: c.message } as never, {} as never) as { route: string; query: string; topicName: string };
  const chunks = out.route === 'knowledge_base' ? await retrieveChunks(out.query, 5, { topicName: out.topicName }) : [];
  const has = (c.has ?? []).map(t => t.toLowerCase());
  const queryHas = has.every(t => out.query.toLowerCase().includes(t));
  const hit = chunks.findIndex(k => has.some(t => `${k.topic} ${k.text}`.toLowerCase().includes(t)));
  rows.push({ cat: c.cat, message: c.message, route: out.route, query: out.query, topicName: out.topicName, queryHas: queryHas, topicsTop5: chunks.map(k => k.topic), firstHit: hit < 0 ? null : hit + 1 });
  console.log(`${rows.length}/${picked.length}`);
}
const n = rows.length;
const summary = { n, routedKb: rows.filter(r => r.route === 'knowledge_base').length, queryHasTerms: rows.filter(r => r.queryHas).length, hitInTop5: rows.filter(r => r.firstHit).length, hitAt1: rows.filter(r => r.firstHit === 1).length };
console.log(summary);
for (const r of rows.filter(r => !r.queryHas || !r.firstHit)) console.log(`- [${r.cat}] "${r.message}" -> "${r.query}" topic="${r.topicName}" top5=${r.topicsTop5.join(' | ')}`);
writeFileSync(flag('out', 'eval/rag_query_eval.results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), model: process.env.LOCAL_MODEL, reasoning: process.env.REASONING_ROUTER, summary, rows }, null, 1));
process.exit(0);
