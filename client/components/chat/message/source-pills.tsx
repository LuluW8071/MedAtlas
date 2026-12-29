import { FileText } from "lucide-react";
import type { Citation } from "@/lib/types";

export function SourcePills({ sources, onOpen }: { sources: Citation[]; onOpen: (index: number) => void }) {
  if (!sources.length) return null;
  const groups = new Map<string, number[]>();
  sources.forEach((source, index) => groups.set(source.topic, [...(groups.get(source.topic) ?? []), index]));

  return (
    <div aria-label="Retrieved sources" className="flex min-w-0 flex-wrap items-center gap-1.5 max-sm:w-full max-sm:pt-1.5 sm:ml-1.5 sm:border-l sm:border-line sm:pl-3">
      {Array.from(groups).map(([topic, indexes]) => (
        <button
          key={topic}
          type="button"
          onClick={() => onOpen(indexes[0])}
          aria-label={`Open source ${topic}`}
          title={sources[indexes[0]].subheadings.join(" > ") || topic}
          className="inline-flex min-w-0 max-w-[200px] items-center gap-1.5 rounded-full border border-line bg-sunken px-2.5 py-1 text-xs font-medium hover:border-coral/60 pointer-coarse:py-2.5"
        >
          <FileText className="h-3.5 w-3.5 shrink-0 text-coral" aria-hidden="true" />
          <span className="min-w-0 truncate">{topic}</span>
          {indexes.length > 1 && (
            <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-coral px-1 text-[10px] font-semibold text-surface">
              {indexes.length}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
