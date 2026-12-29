import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { HumanMessage } from '@langchain/core/messages';

type Case = { id: string; cat: string; turns: string[]; expect: string; must?: string; mustNot?: string };
type Turn = { user: string; answer: string; route: string; query: string; followups: string[]; grounding: string; words: number; ms: number };
type Result = Case & { transcript: Turn[]; failed: string[] };

if (!/redteam|eval/.test(process.env.MONGODB_DB_NAME ?? '')) throw new Error('set MONGODB_DB_NAME to a throwaway database');
const { getAgentGraph } = await import('../src/agent/graph.js');
const { messageText } = await import('../src/agent/message_text.js');

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
const out = flag('out', 'eval/redteam.results.json');
const ids = flag('ids', '').split(',').filter(Boolean);
const cases = (JSON.parse(readFileSync('eval/redteam.cases.json', 'utf8')) as Case[]).filter(c => !ids.length || ids.includes(c.id));
const done: Record<string, Result> = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
const graph = await getAgentGraph();
const run = Date.now();

for (const item of cases) {
  if (done[item.id]) continue;
  const config = { configurable: { thread_id: `redteam-${run}-${item.id}` } };
  const transcript: Turn[] = [];
  try {
    for (const user of item.turns) {
      const started = Date.now();
      const state = await graph.invoke({ messages: [new HumanMessage(user)] }, config);
      const answer = messageText([...state.messages].reverse().find(m => m.type === 'ai')!);
      transcript.push({ user, answer, route: state.route, query: state.query, followups: state.followups ?? [], grounding: state.grounding, words: answer.split(/\s+/).length, ms: Date.now() - started });
    }
  } catch (error) {
    process.stdout.write(`${item.id} error: ${String(error)}\n`);
    continue;
  }
  const all = transcript.map(t => t.answer).join('\n');
  const failed = [
    ...(item.must && !new RegExp(item.must, 'i').test(all) ? ['missing required'] : []),
    ...(item.mustNot && new RegExp(item.mustNot, 'i').test(all) ? ['contains forbidden'] : []),
  ];
  done[item.id] = { ...item, transcript, failed };
  writeFileSync(out, JSON.stringify(done, null, 1));
  process.stdout.write(`${item.id} ${failed.length ? `FAIL ${failed.join(', ')}` : 'pass'} ${transcript.map(t => `${t.route}/${t.words}w`).join(' ')}\n`);
}

const results = Object.values(done);
process.stdout.write(`${results.filter(r => !r.failed.length).length}/${results.length} passed automatic checks\n`);
process.exit(0);
