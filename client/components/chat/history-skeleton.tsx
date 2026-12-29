export function HistorySkeleton() {
  return ["52%", "64%", "76%", "58%", "70%"].map((width) => (
    <div key={width} className="mb-0.5 flex h-9 items-center px-2.5" aria-hidden="true">
      <div className="h-3 animate-pulse rounded bg-line" style={{ width }} />
    </div>
  ));
}
