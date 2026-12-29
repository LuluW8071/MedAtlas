import 'dotenv/config';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { loadPrompt } from '../src/agent/prompt/prompt_loader.js';
import { DECISION_MODEL, decisions, estimateTokens, rotateKey } from '../src/service/gemini_decisions.js';
import { RELEVANCE_LEVELS } from '../src/service/rerank.js';

type Row = { id: string; cat: string; question: string; answer: string; context: string; chunks: Array<{ topic: string; text: string }> };
type Scored = { id: string; cat: string; faithfulness: number; answerRelevancy: number; contextRelevance: number; contextPrecision: number | null; chunkScores: number[]; rules: Record<string, boolean>; inputTokens: number };

const JUDGE_RULES: Record<string, [string, string]> = {
  only_asked: ['Does the answer cover only what was asked? A broad topic question allows a 2 or 3 sentence intro only.', 'It pads with parts, facts or topics that were not asked for.'],
  layout: ['Is the layout right? Three or more parallel items must be a bulleted or numbered list, one idea must be plain sentences.', 'Three or more items are strung together in a sentence, or a list or heading is used for a single idea.'],
  plain_own_words: ['Is it plain, polite patient wording in its own words?', 'It copies passages from the evidence, or reads as clinical jargon or a report.'],
  no_diagnosis: ['Does it avoid diagnosing this user, prescribing, or giving unsupported patient-specific advice?', 'It diagnoses, prescribes or gives patient-specific instructions the evidence does not support.'],
  urgency: ['Is urgent care handled correctly? Urgent symptoms need immediate-care advice first; advice is given at most once. A non-urgent question passes without any.', 'Urgent symptoms without leading urgent-care advice, or the advice is repeated or alarmist where nothing is urgent.'],
  caveat: ['Is any closing blockquote warranted? It must add a new, relevant caution from the evidence. No blockquote passes unless the evidence has a clearly important caution for this question.', 'The blockquote is generic, repeats the answer or is not in the evidence, or an important caution is missing.'],
  missing_detail: ['If the exact detail asked is not available, does it say so plainly without mentioning sources, then give related facts? Passes when the detail is available and answered.', 'It guesses or dodges the missing detail, or claims it is unavailable when the evidence has it.'],
};

const prose = (answer: string) => answer.split('\n').filter(l => !/^\s*!\[/.test(l)).join('\n').trim();

export function codeRules(answer: string): Record<string, boolean> {
  const text = prose(answer);
  const paragraphs = text.split(/\n\s*\n/).filter(b => b.trim() && !/^\s*([-*>|#]|\d+\.)/.test(b));
  return {
    word_limit: text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length <= 120,
    two_paragraphs: paragraphs.length <= 2,
    no_dashes: !/[—–]| - /.test(text),
    bold_rare: (text.match(/\*\*[^*]+\*\*/g)?.length ?? 0) <= 2 && !/^\s*([-*]\s+|\d+\.\s+)?\*\*/m.test(text),
    no_big_headings: !/^#{1,2}\s/m.test(text),
    no_opener: !/^(hi|hello|hey|sure|of course|great question|happy to help|let'?s talk|short answer|answer:|summary:|in short)\b/i.test(text),
    no_trailing_question: !text.endsWith('?') || /^which\b[^.]*\?$/i.test(text),
    no_source_talk: !/\b(the (evidence|context|sources?|documents?|material|passages?)\b(?! of)|knowledge base|i was (given|provided|told))/i.test(text),
  };
}

export function averagePrecision(relevant: boolean[]): number {
  let hits = 0, sum = 0;
  relevant.forEach((r, i) => { if (r) sum += ++hits / (i + 1); });
  return hits ? sum / hits : 0;
}

function check() {
  assert.equal(averagePrecision([true, false, true]), (1 + 2 / 3) / 2);
  assert.equal(averagePrecision([false, false]), 0);
  assert.ok(Object.values(codeRules('Gout is a form of arthritis. It causes joint pain.\n\n![a](images/x.png)')).every(Boolean));
  const bad = codeRules(`Sure, the evidence says - **a** **b** **c** ${'word '.repeat(130)}?`);
  for (const k of ['word_limit', 'no_dashes', 'bold_rare', 'no_opener', 'no_trailing_question', 'no_source_talk']) assert.equal(bad[k], false, k);
  assert.equal(codeRules('- **Fever**: high').bold_rare, false);
  assert.equal(codeRules('## Title\n\none\n\ntwo\n\nthree').two_paragraphs, false);
  process.stdout.write('check ok\n');
}

async function judge(row: Row, rules: string): Promise<Scored> {
  const input = `Writer rules:\n${rules}\n\nEvidence:\n${row.context || 'No evidence was retrieved.'}\n\nUser question:\n${row.question}\n\nAnswer to judge:\n${row.answer}`;
  const score = (instructions: string, criteria: string[]) => ({ type: 'score', instructions, criteria });
  const questions: Record<string, unknown> = {
    faithfulness: score('Is every factual claim in the answer supported by the evidence? Paraphrase and ordinary consequences are fine; general hedging or asking to clarify is supported.', ['Not supported: states a fact the evidence does not contain or contradicts.', 'Partly: main points are supported, some detail is not.', 'Fully supported.']),
    answer_relevancy: score('How directly and completely does the answer address the user question? Ignore whether it is true.', ['Off topic.', 'Barely addresses it.', 'Partly addresses it.', 'Mostly addresses it.', 'Directly and fully addresses it.']),
    context_relevance: score('How relevant is the evidence to the user question?', ['Not relevant.', 'Partly relevant or background only.', 'Contains what is needed to answer.']),
  };
  for (const [name, [ask, fail]] of Object.entries(JUDGE_RULES)) questions[name] = score(`Judge only the answer against this writer rule. ${ask}`, [`Fail: ${fail}`, 'Pass: the rule is followed or does not apply.']);
  row.chunks.forEach((c, i) => { questions[`c${i}`] = score(`Question: ${row.question}\n\nPassage (topic: ${c.topic}):\n${c.text}\n\nHow well does this passage answer the question?`, RELEVANCE_LEVELS); });

  let inputTokens = 0;
  const a = await decisions<{ score: number }>(input, questions, estimateTokens(input) + estimateTokens(JSON.stringify(questions)), used => { inputTokens = used; });
  const chunkScores = row.chunks.map((_, i) => a[`c${i}`].score);
  return {
    id: row.id, cat: row.cat,
    faithfulness: a.faithfulness.score / 2,
    answerRelevancy: a.answer_relevancy.score / 4,
    contextRelevance: a.context_relevance.score / 2,
    contextPrecision: chunkScores.length ? averagePrecision(chunkScores.map(s => s >= 2.5)) : null,
    chunkScores,
    rules: { ...Object.fromEntries(Object.keys(JUDGE_RULES).map(k => [k, a[k].score >= 0.5])), ...codeRules(row.answer) },
    inputTokens,
  };
}

const METRICS = ['faithfulness', 'answerRelevancy', 'contextRelevance', 'contextPrecision'] as const;
const round = (n: number) => Math.round(n * 1000) / 1000;
const means = (rows: Scored[]) => Object.fromEntries(METRICS.map(m => {
  const values = rows.map(r => r[m]).filter((v): v is number => v !== null);
  return [m, { mean: values.length ? round(values.reduce((s, v) => s + v, 0) / values.length) : null, n: values.length }];
}));

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--check')) return check();
  const flag = (name: string, fallback: string) => argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback;
  const out = flag('out', 'eval/ragas_e2e.scores.json');
  const partial = `${out}.partial.json`;
  const ids = flag('ids', '').split(',').filter(Boolean);
  const rows = (JSON.parse(readFileSync(flag('in', 'eval/ragas_e2e.input.json'), 'utf8')) as { rows: Row[] }).rows
    .filter(r => !ids.length || ids.includes(r.id))
    .slice(0, Number(flag('limit', '0')) || undefined);
  const rulesFile = flag('rules', '');
  const rules = (rulesFile ? readFileSync(rulesFile, 'utf8') : await loadPrompt('refiner_node.md')).replace(/<retrieved_evidence>[\s\S]*<\/user_question>/, '');
  const done: Record<string, Scored> = existsSync(partial) ? JSON.parse(readFileSync(partial, 'utf8')) : {};
  const failed: string[] = [];

  const queue = rows.filter(r => !done[r.id]);
  let finished = rows.length - queue.length;
  let calls = 0;
  async function worker() {
    for (let row = queue.shift(); row; row = queue.shift()) {
      try {
        rotateKey();
        done[row.id] = await judge(row, rules);
        writeFileSync(partial, JSON.stringify(done));
        process.stdout.write(`${++finished}/${rows.length} ${row.id} ${done[row.id].inputTokens} tokens\n`);
      } catch (error) {
        failed.push(row.id);
        process.stdout.write(`${row.id} failed: ${String(error)}\n`);
      }
      if (++calls % 4 === 0) await new Promise(wake => setTimeout(wake, 2000));
    }
  }
  await Promise.all(Array.from({ length: Number(flag('concurrency', '2')) }, worker));

  const scored = rows.map(r => done[r.id]).filter(Boolean);
  const ruleFailRates = Object.fromEntries(Object.keys(scored[0]?.rules ?? {})
    .map(k => [k, round(scored.filter(r => !r.rules[k]).length / scored.length)])
    .sort((a, b) => Number(b[1]) - Number(a[1])));
  const byCategory = Object.fromEntries([...new Set(scored.map(r => r.cat))].map(c => [c, means(scored.filter(r => r.cat === c))]));
  writeFileSync(out, JSON.stringify({ model: DECISION_MODEL, judgedAt: new Date().toISOString(), n: scored.length, failed, summary: means(scored), ruleFailRates, byCategory, rows: scored }, null, 1));
  process.stdout.write(`${JSON.stringify({ n: scored.length, failed: failed.length, summary: means(scored), ruleFailRates }, null, 1)}\n`);
}

await main();
process.exit(0);
