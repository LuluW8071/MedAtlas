export function HistorySkeleton({ count }: { count: number }) {
  const widths = ["52%", "64%", "76%", "58%", "70%", "48%", "68%"];
  return widths.slice(0, count).map((width) => (
    <div key={width} className="flex h-11 items-center gap-2.5 rounded-xl px-2.5" aria-hidden="true">
      <div className="h-5 w-5 shrink-0 animate-pulse rounded-full bg-slate-200 dark:bg-zinc-800" />
      <div className="h-3 animate-pulse rounded bg-slate-200 dark:bg-zinc-800" style={{ width }} />
    </div>
  ));
}
