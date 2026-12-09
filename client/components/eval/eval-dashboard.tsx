"use client";

import { AlertTriangle, Download, FileJson, Upload } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { aggregate, groupBy, integrityMismatches, orderDifficulties, scoreQuery, validateResults } from "@/lib/eval/metrics";
import { KS, type Aggregate, type EvalResults, type K, type ScoredQuery } from "@/lib/eval/types";

import { Donut, GroupedBars, Legend, LineChart, MeterRow, PALETTE } from "./charts";
import { FilterBar, QueryDrawer, QueryTable, applyFilters, emptyFilters, type Filters } from "./query-table";

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const BLUE = PALETTE[0];
const GREEN = PALETTE[1];

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 ${className}`}>
      <h2 className="mb-3 text-sm font-semibold text-slate-700 dark:text-zinc-200">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="text-xs uppercase tracking-wide text-slate-500 dark:text-zinc-400">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">{sub}</div>}
    </div>
  );
}

function AggregateTable({ rows, k }: { rows: [string, Aggregate][]; k: K }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-100/80 text-xs uppercase tracking-wide text-slate-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr><th className="px-3 py-2">Group</th><th className="px-3 py-2 text-right">n</th><th className="px-3 py-2 text-right">Recall@{k}</th><th className="px-3 py-2 text-right">MRR@{k}</th><th className="px-3 py-2 text-right">Hit@{k}</th></tr>
        </thead>
        <tbody>
          {rows.map(([name, agg]) => (
            <tr key={name} className="border-t border-slate-200 dark:border-zinc-800">
              <td className="max-w-[18rem] truncate px-3 py-2" title={name}>{name}</td>
              <td className="px-3 py-2 text-right tabular-nums">{agg.n}</td>
              <td className="px-3 py-2 text-right tabular-nums">{pct(agg.recall[k])}</td>
              <td className="px-3 py-2 text-right tabular-nums">{agg.mrr[k].toFixed(3)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{pct(agg.hitRate[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EvalDashboard() {
  const [results, setResults] = useState<EvalResults>();
  const [fileName, setFileName] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [k, setK] = useState<K>(5);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [open, setOpen] = useState<ScoredQuery>();
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const scored = useMemo(() => (results ? results.queries.map(scoreQuery) : []), [results]);
  const overall = useMemo(() => aggregate(scored), [scored]);
  const mismatches = useMemo(() => integrityMismatches(scored), [scored]);
  const filtered = useMemo(() => applyFilters(scored, filters), [scored, filters]);

  const byDifficulty = useMemo(() => groupBy(scored, item => [item.q.difficulty]), [scored]);
  const byCategory = useMemo(() => groupBy(scored, item => [item.q.category]), [scored]);
  const byDocument = useMemo(() => groupBy(scored, item => item.q.docIds), [scored]);
  const byTopic = useMemo(() => groupBy(scored, item => item.q.expected.map(chunk => chunk.topic)), [scored]);
  const byShape = useMemo(() => ({ "Single-chunk": aggregate(scored.filter(item => !item.multi)), "Multi-chunk": aggregate(scored.filter(item => item.multi)) }), [scored]);

  const outcomes = useMemo(() => {
    const count = (status: string) => scored.filter(item => item.status === status).length;
    return { hit: count("hit"), partial: count("partial"), miss: count("miss") };
  }, [scored]);
  const failures = useMemo(() => scored.filter(item => item.status !== "hit"), [scored]);
  const failureReasons = useMemo(() => {
    const count = (reason: string) => failures.filter(item => item.failure === reason).length;
    return { wrong_section: count("wrong_section"), topic_miss: count("topic_miss"), partial_multi: count("partial_multi") };
  }, [failures]);

  const difficulties = orderDifficulties(Object.keys(byDifficulty));
  const categories = Object.keys(byCategory).sort();
  const documents = Object.keys(byDocument).sort();
  const topicRows = useMemo(() => Object.entries(byTopic).filter(([, agg]) => agg.n >= 1).sort((a, b) => a[1].recall[k] - b[1].recall[k] || b[1].n - a[1].n), [byTopic, k]);

  async function load(file: File) {
    setFileName(file.name);
    setResults(undefined);
    setFilters(emptyFilters);
    try {
      const validation = validateResults(JSON.parse(await file.text()));
      setErrors(validation.errors);
      setWarnings(validation.warnings);
      setResults(validation.results);
    } catch {
      setErrors(["File is not valid JSON."]);
      setWarnings([]);
    }
  }

  function exportReport() {
    if (!results) return;
    const table = (groups: Record<string, Aggregate>) => Object.fromEntries(Object.entries(groups).map(([name, agg]) => [name, agg]));
    const report = {
      kind: "retrieval-eval-report",
      exportedAt: new Date().toISOString(),
      source: { fileName, datasetVersion: results.datasetVersion, generatedAt: results.generatedAt, config: results.config },
      overall,
      outcomes,
      failureReasons,
      byDifficulty: table(byDifficulty),
      byCategory: table(byCategory),
      byDocument: table(byDocument),
      byTopic: table(byTopic),
      byShape,
      failedQueries: failures.map(item => ({ id: item.q.id, query: item.q.query, difficulty: item.q.difficulty, category: item.q.category, status: item.status, failure: item.failure, expectedChunkIds: item.q.chunkIds, ranks: item.ranks })),
      queries: scored.map(item => ({ id: item.q.id, ranks: item.ranks, firstRank: item.firstRank, recall: item.recall, mrr: item.mrr, status: item.status })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `retrieval-eval-report-${results.datasetVersion}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const dimension = (groups: Record<string, Aggregate>, names: string[]) => ({
    names,
    recall: names.map(name => groups[name].recall[k]),
    mrr: names.map(name => groups[name].mrr[k]),
  });

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200/60 bg-white/75 backdrop-blur-md dark:border-zinc-800/60 dark:bg-black/65">
        <div className="mx-auto flex h-16 max-w-[88rem] items-center justify-between gap-4 px-4">
          <Link href="/" className="text-lg font-bold tracking-tight">Med<span className="text-[#1d76bc]">Atlas</span> <span className="ml-1 text-sm font-medium text-slate-500 dark:text-zinc-400">Retrieval evaluation</span></Link>
          <div className="flex items-center gap-2">
            {results && <button type="button" onClick={exportReport} className="flex items-center gap-1.5 rounded-xl bg-[#1d76bc] px-3 py-2 text-sm font-medium text-white hover:opacity-90"><Download className="h-4 w-4" />Export report JSON</button>}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[88rem] space-y-6 px-4 py-6">
        <div
          onDragOver={event => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file) void load(file); }}
          className={`flex flex-wrap items-center gap-4 rounded-2xl border-2 border-dashed p-5 transition-colors ${dragging ? "border-[#1d76bc] bg-[#1d76bc]/5" : "border-slate-300 dark:border-zinc-700"}`}
        >
          <FileJson className="h-8 w-8 text-[#1d76bc]" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{fileName || "Upload an evaluation results JSON"}</div>
            <div className="text-sm text-slate-500 dark:text-zinc-400">Drop the file here or choose it. Everything is computed in your browser from the per-query results; nothing is uploaded.</div>
          </div>
          <input ref={input} type="file" accept="application/json,.json" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void load(file); event.target.value = ""; }} />
          <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:border-zinc-700 dark:hover:bg-zinc-800"><Upload className="h-4 w-4" />Choose file</button>
        </div>

        {errors.length > 0 && (
          <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm">
            <div className="mb-1 flex items-center gap-2 font-semibold text-red-700 dark:text-red-300"><AlertTriangle className="h-4 w-4" />Validation failed</div>
            <ul className="list-disc space-y-0.5 pl-5">{errors.map(message => <li key={message}>{message}</li>)}</ul>
          </div>
        )}
        {results && warnings.length > 0 && <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"><ul className="list-disc space-y-0.5 pl-5">{warnings.map(message => <li key={message}>{message}</li>)}</ul></div>}

        {!results && errors.length === 0 && (
          <div className="rounded-2xl border border-slate-200 p-10 text-center text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
            No report loaded. Generate one with <code className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-zinc-800">bun scripts/eval_run.ts</code> in <code className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-zinc-800">server/</code> and upload the results file.
          </div>
        )}

        {results && (
          <>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-slate-500 dark:text-zinc-400">
              <span>Dataset <b className="text-slate-700 dark:text-zinc-200">{results.datasetVersion}</b></span>
              <span>Pipeline <b className="text-slate-700 dark:text-zinc-200">{results.config.pipeline}</b></span>
              <span>Collection <b className="text-slate-700 dark:text-zinc-200">{results.config.collection}</b></span>
              <span>Generated {new Date(results.generatedAt).toLocaleString()}</span>
              <span className={mismatches ? "text-amber-600" : "text-emerald-600"}>{mismatches ? `${mismatches} queries differ from stored metrics (recomputed values shown)` : "Metrics verified against per-query results"}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
              <Stat label="Queries" value={`${overall.n}`} sub={`${scored.filter(item => item.multi).length} multi-chunk`} />
              <Stat label="Recall@1" value={pct(overall.recall[1])} />
              <Stat label="Recall@3" value={pct(overall.recall[3])} />
              <Stat label="Recall@5" value={pct(overall.recall[5])} />
              <Stat label="Recall@10" value={pct(overall.recall[10])} sub="mean recall" />
              <Stat label="MRR@10" value={overall.mrr[10].toFixed(3)} sub="overall MRR" />
              <Stat label="Hit@10" value={pct(overall.hitRate[10])} />
              <Stat label="Failed" value={`${failures.length}`} sub={`${outcomes.miss} miss · ${outcomes.partial} partial`} />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Recall@K and MRR@K">
                <LineChart xs={KS.map(value => `@${value}`)} series={[{ name: "Recall", color: BLUE, values: KS.map(value => overall.recall[value]) }, { name: "MRR", color: GREEN, values: KS.map(value => overall.mrr[value]) }]} />
                <Legend items={[{ name: "Recall@K", color: BLUE }, { name: "MRR@K", color: GREEN }]} />
              </Card>
              <Card title="Recall@K by difficulty">
                <GroupedBars categories={KS.map(value => `@${value}`)} series={difficulties.map((name, index) => ({ name, color: PALETTE[index % PALETTE.length], values: KS.map(value => byDifficulty[name].recall[value]) }))} />
                <Legend items={difficulties.map((name, index) => ({ name, color: PALETTE[index % PALETTE.length] }))} />
              </Card>
            </div>

            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500 dark:text-zinc-400">Breakdowns at</span>
              {KS.map(value => <button key={value} type="button" onClick={() => setK(value)} className={`rounded-lg px-3 py-1 font-medium ${k === value ? "bg-[#1d76bc] text-white" : "bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"}`}>K = {value}</button>)}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title={`Difficulty-wise Recall@${k} and MRR@${k}`}>
                <GroupedBars categories={dimension(byDifficulty, difficulties).names} series={[{ name: `Recall@${k}`, color: BLUE, values: dimension(byDifficulty, difficulties).recall }, { name: `MRR@${k}`, color: GREEN, values: dimension(byDifficulty, difficulties).mrr }]} />
                <Legend items={[{ name: `Recall@${k}`, color: BLUE }, { name: `MRR@${k}`, color: GREEN }]} />
              </Card>
              <Card title={`Category-wise Recall@${k} and MRR@${k}`}>
                <GroupedBars categories={categories} series={[{ name: `Recall@${k}`, color: BLUE, values: categories.map(name => byCategory[name].recall[k]) }, { name: `MRR@${k}`, color: GREEN, values: categories.map(name => byCategory[name].mrr[k]) }]} />
                <Legend items={[{ name: `Recall@${k}`, color: BLUE }, { name: `MRR@${k}`, color: GREEN }]} />
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <Card title="Query distribution by difficulty"><Donut slices={difficulties.map((name, index) => ({ name, value: byDifficulty[name].n, color: PALETTE[index % PALETTE.length] }))} /></Card>
              <Card title="Retrieval outcomes (all ground-truth chunks within top 10)"><Donut centerLabel="queries" slices={[{ name: "Hit", value: outcomes.hit, color: GREEN }, { name: "Partial", value: outcomes.partial, color: PALETTE[2] }, { name: "Miss", value: outcomes.miss, color: PALETTE[4] }]} /></Card>
              <Card title="Why queries failed"><Donut centerLabel="failed" slices={[{ name: "Right topic, wrong chunk", value: failureReasons.wrong_section, color: PALETTE[2] }, { name: "Topic not retrieved", value: failureReasons.topic_miss, color: PALETTE[4] }, { name: "Only some chunks found", value: failureReasons.partial_multi, color: PALETTE[3] }]} /></Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title={`Single vs multi-chunk (K = ${k})`}><AggregateTable k={k} rows={Object.entries(byShape).filter(([, agg]) => agg.n > 0)} /></Card>
              <Card title={`Document-wise (K = ${k})`}><AggregateTable k={k} rows={Object.entries(byDocument)} /></Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card title={`Weakest topics at K = ${k}`}>
                <div className="space-y-3">{topicRows.slice(0, 12).map(([name, agg]) => <MeterRow key={name} label={name} value={agg.recall[k]} n={agg.n} color={PALETTE[4]} />)}</div>
              </Card>
              <Card title={`Strongest topics at K = ${k}`}>
                <div className="space-y-3">{[...topicRows].reverse().slice(0, 12).map(([name, agg]) => <MeterRow key={name} label={name} value={agg.recall[k]} n={agg.n} color={GREEN} />)}</div>
              </Card>
            </div>

            <Card title={`Per-topic performance (${topicRows.length} topics, K = ${k})`}>
              <div className="thin-scrollbar max-h-96 overflow-y-auto"><AggregateTable k={k} rows={topicRows} /></div>
            </Card>

            <Card title={`Retrieval gaps: ${failures.length} failed queries`}>
              {failures.length === 0 ? <p className="text-sm text-slate-500">Every query found all of its ground-truth chunks in the top 10.</p> : (
                <ul className="thin-scrollbar max-h-72 space-y-1.5 overflow-y-auto text-sm">
                  {failures.map(item => (
                    <li key={item.q.id}>
                      <button type="button" onClick={() => setOpen(item)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-zinc-900">
                        <span className="mr-2 rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-700 dark:text-red-300">{item.failure?.replace("_", " ")}</span>
                        {item.q.query}
                        <span className="ml-2 text-xs text-slate-400">{item.q.difficulty} · {item.q.topic}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Per-query results">
              <div className="space-y-4">
                <FilterBar filters={filters} onChange={setFilters} options={{ difficulties, categories, documents }} />
                <QueryTable items={filtered} onOpen={setOpen} />
              </div>
            </Card>
          </>
        )}
      </main>
      {open && <QueryDrawer item={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}
