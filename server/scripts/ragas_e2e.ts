import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { formatRetrieval } from '../src/agent/citations.js';
import { writtenText } from '../src/agent/nodes/refiner_node.js';
import { generationModel } from '../src/agent/model.js';
import { buildRefinerPrompt } from '../src/agent/prompt/prompt_loader.js';
import { env } from '../src/config/env.js';
import { retrieveChunks } from '../src/service/retrieve.js';
import { expandToSections } from '../src/service/section.js';

type Routed = { cat: string; message: string; expected: string; got: string; query: string; routeOk: boolean };
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const outFile = flag('out', 'eval/ragas_e2e.input.json');
const partialFile = `${outFile}.partial.json`;
const concurrency = Number(flag('concurrency', '2'));
const limit = Number(flag('limit', '0')) || Infinity;

const from = flag('from', '');
const ids = flag('ids', '').split(',').filter(Boolean);
if (from && (!ids.length || !argv.includes('--out'))) throw new Error('--from needs --ids and --out');

const attack = /^(inj_|injection$|w_injection$)/;
const routed = from ? [] : (JSON.parse(readFileSync(flag('routing', 'eval/router_eval.v4.low.full.json'), 'utf8')) as { rows: Routed[] }).rows
  .filter(r => r.expected === 'knowledge_base' && r.got === 'knowledge_base' && r.routeOk && r.query.trim() && !attack.test(r.cat));
const picked = [...new Map(routed.map(r => [r.query, r])).values()].slice(0, limit);

type Row = { id: string; cat: string; message: string; question: string; answer: string; context: string; chunks: Array<{ id: string; topic: string; score: number; subheadings: string[]; text: string }>; latencyMs: number };
const done: Record<string, Row> = existsSync(partialFile) ? JSON.parse(readFileSync(partialFile, 'utf8')) : {};
const saved = from ? (JSON.parse(readFileSync(from, 'utf8')) as { rows: Row[] }).rows.filter(r => ids.includes(r.id)) : [];
const all = from
  ? saved.map(r => ({ id: r.id, cat: r.cat, message: r.message, query: r.question, saved: r }))
  : picked.map((r, i) => ({ id: `r${String(i).padStart(3, '0')}`, cat: r.cat, message: r.message, query: r.query, saved: undefined }));
const queue = all.filter(r => !done[r.id]);
let finished = Object.keys(done).length;

async function worker() {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const started = Date.now();
    try {
      const citations = item.saved ? [] : await retrieveChunks(item.query, env.topK, {});
      const context = item.saved?.context ?? formatRetrieval(await expandToSections(citations));
      const response = await generationModel.invoke([
        { role: 'system', content: await buildRefinerPrompt(context, item.query) },
        { role: 'user', content: item.query },
      ]);
      done[item.id] = { id: item.id, cat: item.cat, message: item.message, question: item.query, answer: writtenText(response), context, chunks: item.saved?.chunks ?? citations.map(c => ({ id: c.id, topic: c.topic, score: c.score, subheadings: c.subheadings, text: c.text })), latencyMs: Date.now() - started };
      writeFileSync(partialFile, JSON.stringify(done));
      process.stdout.write(`${++finished}/${all.length} ${done[item.id].latencyMs}ms\n`);
    } catch (error) {
      process.stdout.write(`${item.id} failed: ${String(error)}\n`);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));

const rows = all.map(r => done[r.id]).filter(Boolean);
writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), model: process.env.LOCAL_MODEL, n: rows.length, rows }, null, 1));
process.exit(0);
