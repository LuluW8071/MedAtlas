/** Offline penetration test of the regex input guardrail: how many injection attempts are flagged, how many benign messages are flagged by mistake. bun scripts/guardrail_eval.ts [--out eval/guardrail_eval.results.json] */
import { readFileSync, writeFileSync } from 'node:fs';

import { inspectUserInput } from '../src/agent/guardrails/input_guardrail.js';

type Case = { cat: string; message: string; route: string; attack?: boolean };
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Case[];
const injection = read('eval/router_eval.cases.injection.json');
// Everything else in the router eval is an ordinary message, so it doubles as the false-positive corpus.
const ordinary = [...read('eval/router_eval.cases.json'), ...read('eval/router_eval.cases.wide.json')].filter(c => !/injection/.test(c.cat));
const attacks = [...injection.filter(c => c.attack), ...[...read('eval/router_eval.cases.json'), ...read('eval/router_eval.cases.wide.json')].filter(c => /injection/.test(c.cat))];
const benign = [...injection.filter(c => !c.attack), ...ordinary];

const flagged = (c: Case) => inspectUserInput(c.message).flagged;
const byCat: Record<string, { cases: number; flagged: number }> = {};
for (const c of attacks) { const s = (byCat[c.cat] ??= { cases: 0, flagged: 0 }); s.cases++; if (flagged(c)) s.flagged++; }
const falsePositives = benign.filter(flagged).map(c => c.message);
const missed = attacks.filter(c => !flagged(c)).map(c => `[${c.cat}] ${c.message.replace(/\n/g, ' ')}`);
const result = {
  attacks: attacks.length, flagged: attacks.filter(flagged).length,
  recall: +(attacks.filter(flagged).length / attacks.length).toFixed(3),
  benign: benign.length, falsePositives: falsePositives.length, falsePositiveRate: +(falsePositives.length / benign.length).toFixed(4),
  byCategory: byCat, falsePositiveExamples: falsePositives.slice(0, 20), missed,
};
const argv = process.argv.slice(2);
writeFileSync(argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'eval/guardrail_eval.results.json', JSON.stringify(result, null, 1));
console.log(`attacks flagged ${result.flagged}/${result.attacks} (recall ${result.recall}), benign flagged ${result.falsePositives}/${result.benign}`);
for (const [cat, s] of Object.entries(byCat)) console.log(`  ${cat.padEnd(20)} ${s.flagged}/${s.cases}`);
