import { FileText } from "lucide-react";
import type { Citation } from "@/lib/types";

export function SourcePills({ sources, onOpen }: { sources: Citation[]; onOpen: (index: number) => void }) {
  if (!sources.length) return null;
  const groups = new Map<string, number[]>();
  sources.forEach((source, index) => groups.set(source.topic, [...(groups.get(source.topic) ?? []), index]));

  return (
    <div aria-label="Retrieved sources" className="ml-1 flex min-w-0 flex-1 flex-wrap items-center gap-1.5 border-l border-slate-200 pl-2.5 dark:border-zinc-800">
      {Array.from(groups).map(([topic, indexes]) => (
        <button
          key={topic}
          type="button"
          onClick={() => onOpen(indexes[0])}
          aria-label={`Open source ${topic}`}
          title={sources[indexes[0]].subheadings.join(" > ") || topic}
          className="inline-flex w-fit min-w-0 max-w-[200px] shrink items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-[#1d76bc] hover:bg-slate-200/80 hover:text-slate-900 dark:border-zinc-700/60 dark:bg-zinc-800/90 dark:text-slate-200 dark:hover:border-sky-300 dark:hover:bg-zinc-700/90 dark:hover:text-slate-100"
        >
          <FileText className="h-4 w-4 shrink-0 text-[#1d76bc] dark:text-sky-300" />
          <span className="min-w-0 truncate">{topic}</span>
          {indexes.length > 1 && (
            <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[#1d76bc] px-1 text-[10px] font-semibold text-white dark:bg-sky-300 dark:text-zinc-900">
              {indexes.length}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
