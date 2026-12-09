"use client";

import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { ScoredQuery, Status } from "@/lib/eval/types";

export interface Filters {
  difficulty: string;
  category: string;
  document: string;
  topic: string;
  status: string;
  search: string;
}

export const emptyFilters: Filters = { difficulty: "all", category: "all", document: "all", topic: "", status: "all", search: "" };

const PAGE_SIZE = 25;
const STATUS_STYLE: Record<Status, string> = {
  hit: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  partial: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  miss: "bg-red-500/15 text-red-700 dark:text-red-300",
};

export function applyFilters(items: ScoredQuery[], f: Filters): ScoredQuery[] {
  const topic = f.topic.trim().toLowerCase();
  const search = f.search.trim().toLowerCase();
  return items.filter(({ q, status }) =>
    (f.difficulty === "all" || q.difficulty === f.difficulty) &&
    (f.category === "all" || q.category === f.category) &&
    (f.document === "all" || q.docIds.includes(f.document)) &&
    (f.status === "all" || status === f.status) &&
    (!topic || q.expected.some(chunk => chunk.topic.toLowerCase().includes(topic))) &&
    (!search || q.query.toLowerCase().includes(search) || q.id.toLowerCase().includes(search)),
  );
}

export function FilterBar({ filters, onChange, options }: { filters: Filters; onChange: (next: Filters) => void; options: { difficulties: string[]; categories: string[]; documents: string[] } }) {
  const select = "rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={filters.search} onChange={event => set({ search: event.target.value })} placeholder="Search query text or id" className={`${select} w-56`} />
      <input value={filters.topic} onChange={event => set({ topic: event.target.value })} placeholder="Expected topic" className={`${select} w-40`} />
      <select value={filters.difficulty} onChange={event => set({ difficulty: event.target.value })} className={select}>
        <option value="all">All difficulties</option>
        {options.difficulties.map(name => <option key={name}>{name}</option>)}
      </select>
      <select value={filters.category} onChange={event => set({ category: event.target.value })} className={select}>
        <option value="all">All categories</option>
        {options.categories.map(name => <option key={name}>{name}</option>)}
      </select>
      <select value={filters.document} onChange={event => set({ document: event.target.value })} className={select}>
        <option value="all">All documents</option>
        {options.documents.map(name => <option key={name} value={name}>{name.length > 40 ? `${name.slice(0, 40)}…` : name}</option>)}
      </select>
      <select value={filters.status} onChange={event => set({ status: event.target.value })} className={select}>
        <option value="all">All outcomes</option>
        <option value="hit">Hit (all found)</option>
        <option value="partial">Partial</option>
        <option value="miss">Miss</option>
      </select>
      <button type="button" onClick={() => onChange(emptyFilters)} className="rounded-lg px-2.5 py-1.5 text-sm text-[#1d76bc] hover:bg-slate-100 dark:text-sky-300 dark:hover:bg-zinc-800">Reset</button>
    </div>
  );
}

export function QueryTable({ items, onOpen }: { items: ScoredQuery[]; onOpen: (item: ScoredQuery) => void }) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<"order" | "rank" | "recall">("order");
  useEffect(() => setPage(0), [items, sort]);

  const sorted = useMemo(() => {
    if (sort === "order") return items;
    return [...items].sort((a, b) => (sort === "rank" ? (b.firstRank || 99) - (a.firstRank || 99) : a.recall[10] - b.recall[10]));
  }, [items, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const view = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-sm text-slate-500 dark:text-zinc-400">
        <span>{items.length} queries</span>
        <label className="flex items-center gap-2">
          Sort
          <select value={sort} onChange={event => setSort(event.target.value as typeof sort)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900">
            <option value="order">Dataset order</option>
            <option value="rank">Worst first rank</option>
            <option value="recall">Lowest Recall@10</option>
          </select>
        </label>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-zinc-800">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="bg-slate-100/80 text-xs uppercase tracking-wide text-slate-500 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2">Query</th>
              <th className="px-3 py-2">Difficulty</th>
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2">Expected topic</th>
              <th className="px-3 py-2 text-center">Expected</th>
              <th className="px-3 py-2 text-center">Ranks</th>
              <th className="px-3 py-2 text-center">R@1</th>
              <th className="px-3 py-2 text-center">R@10</th>
              <th className="px-3 py-2 text-center">Result</th>
            </tr>
          </thead>
          <tbody>
            {view.map(item => (
              <tr key={item.q.id} onClick={() => onOpen(item)} className="cursor-pointer border-t border-slate-200 hover:bg-slate-50 dark:border-zinc-800 dark:hover:bg-zinc-900/60">
                <td className="max-w-[26rem] px-3 py-2"><div className="line-clamp-2">{item.q.query}</div><div className="text-xs text-slate-400">{item.q.id}</div></td>
                <td className="px-3 py-2">{item.q.difficulty}</td>
                <td className="px-3 py-2">{item.q.category}</td>
                <td className="max-w-[12rem] truncate px-3 py-2" title={item.q.topic}>{item.q.topic}{item.q.chunkIds.length > 1 ? ` +${item.q.chunkIds.length - 1}` : ""}</td>
                <td className="px-3 py-2 text-center tabular-nums">{item.q.chunkIds.length}</td>
                <td className="px-3 py-2 text-center tabular-nums">{item.ranks.map(rank => rank || "–").join(", ")}</td>
                <td className="px-3 py-2 text-center">{item.hit[1] ? <Check className="mx-auto h-4 w-4 text-emerald-500" /> : <X className="mx-auto h-4 w-4 text-red-500" />}</td>
                <td className="px-3 py-2 text-center tabular-nums">{(item.recall[10] * 100).toFixed(0)}%</td>
                <td className="px-3 py-2 text-center"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[item.status]}`}>{item.status}</span></td>
              </tr>
            ))}
            {view.length === 0 && <tr><td colSpan={9} className="px-3 py-8 text-center text-slate-500">No queries match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm">
        <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-zinc-700"><ChevronLeft className="h-4 w-4" /></button>
        <span className="tabular-nums">{page + 1} / {pages}</span>
        <button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-zinc-700"><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

export function QueryDrawer({ item, onClose }: { item: ScoredQuery; onClose: () => void }) {
  const { q } = item;
  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  const pagesOf = (start: number | null, end?: number | null) => (start === null ? "–" : end && end !== start ? `${start}–${end}` : `${start}`);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside onClick={event => event.stopPropagation()} className="animate-source-from-right thin-scrollbar h-full w-full max-w-3xl overflow-y-auto bg-white p-6 shadow-2xl dark:bg-zinc-950">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-400">{q.id} · {q.difficulty} · {q.category}</div>
            <h2 className="mt-1 text-lg font-semibold">{q.query}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800"><X className="h-5 w-5" /></button>
        </div>

        <div className="mb-5 flex flex-wrap gap-2 text-xs">
          <span className={`rounded-full px-2.5 py-1 font-medium ${STATUS_STYLE[item.status]}`}>{item.status}{item.failure ? ` · ${item.failure.replace("_", " ")}` : ""}</span>
          {[1, 3, 5, 10].map(k => <span key={k} className="rounded-full bg-slate-100 px-2.5 py-1 dark:bg-zinc-800">R@{k} {(item.recall[k as 1] * 100).toFixed(0)}% · MRR {item.mrr[k as 1].toFixed(2)}</span>)}
        </div>

        <section className="mb-5">
          <h3 className="mb-1 text-sm font-semibold">Expected answer</h3>
          <p className="text-sm text-slate-700 dark:text-zinc-300">{q.answer}</p>
          {q.evidence.map(ev => <blockquote key={ev.chunkId} className="mt-2 border-l-2 border-[#1d76bc] pl-3 text-xs italic text-slate-600 dark:text-zinc-400">“{ev.quote}”</blockquote>)}
        </section>

        <section className="mb-5">
          <h3 className="mb-2 text-sm font-semibold">Ground-truth chunks</h3>
          <div className="space-y-2">
            {q.expected.map(chunk => (
              <div key={chunk.chunkId} className={`rounded-xl border p-3 text-sm ${chunk.rank ? "border-emerald-500/40 bg-emerald-500/5" : "border-red-500/40 bg-red-500/5"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">{chunk.topic} · {chunk.subheadings.join(", ")}</span>
                  <span>{chunk.rank ? `retrieved at rank ${chunk.rank}` : "not in top 15"} · pp. {pagesOf(chunk.pageStart, chunk.pageEnd)}</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-400">{chunk.chunkId}</div>
                <p className="mt-1.5 text-slate-600 dark:text-zinc-400">{chunk.snippet}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Retrieved results</h3>
          <ol className="space-y-2">
            {q.retrieved.map(hit => (
              <li key={hit.chunkId} className={`rounded-xl border p-3 text-sm ${hit.relevant ? "border-emerald-500/50 bg-emerald-500/10" : "border-slate-200 dark:border-zinc-800"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">#{hit.rank} {hit.topic} · {hit.subheadings.join(", ")}</span>
                  <span className="tabular-nums">{hit.relevant ? "✓ relevant · " : ""}score {hit.score.toFixed(3)}{hit.pageStart !== null ? ` · p. ${hit.pageStart}` : ""}</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-400">{hit.chunkId}</div>
                <p className="mt-1.5 line-clamp-3 text-slate-600 dark:text-zinc-400">{hit.snippet}</p>
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}
