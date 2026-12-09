export function AssistantResponseSkeleton() {
  return (
    <div role="status" aria-label="Assistant is thinking" className="w-full max-w-[90%] space-y-2.5 py-1">
      <div className="h-4 w-[92%] animate-pulse rounded-md bg-slate-200 dark:bg-zinc-800/90" />
      <div className="h-4 w-[80%] animate-pulse rounded-md bg-slate-200/80 dark:bg-zinc-800/70" />
      <div className="h-4 w-[65%] animate-pulse rounded-md bg-slate-200/60 dark:bg-zinc-800/50" />
    </div>
  );
}
