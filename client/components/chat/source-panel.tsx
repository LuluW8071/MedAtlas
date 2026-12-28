"use client";

import { ChevronDown, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Citation } from "@/lib/types";
import { Markdown } from "./markdown";

export function SourcePanel({
  sources,
  focusIndex,
  onClose,
}: {
  sources: Citation[];
  focusIndex: number;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(() => new Set([focusIndex]));
  const listRef = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => setOpen((current) => new Set(current).add(focusIndex)), [focusIndex]);

  // Waits for the section to be expanded, or the list is still too short to reach it.
  // Scrolls this list only; scrollIntoView would also move the page.
  const focusOpen = open.has(focusIndex);
  useEffect(() => {
    if (focusOpen) listRef.current?.scrollTo({ top: refs.current[focusIndex]?.offsetTop ?? 0, behavior: "smooth" });
  }, [focusIndex, focusOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (index: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(index)) next.add(index);
      return next;
    });

  return (
    <aside aria-label="Sources" className="animate-source-from-right fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden border-l border-line bg-surface sm:w-[27rem] xl:static xl:z-auto xl:my-2 xl:mr-2 xl:shrink-0 xl:rounded-xl xl:border">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line pl-5 pr-2">
        <h2 className="text-sm font-medium">Sources for this answer</h2>
        <button type="button" onClick={onClose} aria-label="Close sources" title="Close" className="rounded-lg p-2 text-muted pointer-coarse:p-3 hover:bg-sunken hover:text-ink">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div ref={listRef} className="thin-scrollbar relative min-h-0 flex-1 divide-y divide-line overflow-y-auto px-5 pb-8">
        {sources.map((source, index) => (
          <section
            key={source.id}
            ref={(element) => {
              refs.current[index] = element;
            }}
          >
            <button type="button" onClick={() => toggle(index)} aria-expanded={open.has(index)} className="flex w-full items-start gap-3 py-4 text-left hover:text-accent">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium leading-snug">{source.topic}</span>
                {source.subheadings.length > 0 && <span className="mt-0.5 block text-sm text-muted">{source.subheadings.join(", ")}</span>}
              </span>
              <span className="mt-0.5 shrink-0 text-xs tabular-nums text-muted" title="Relevance score">{source.score.toFixed(3)}</span>
              <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted transition-transform ${open.has(index) ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {open.has(index) && (
              <div className="pb-6">
                <Markdown text={source.text} />
              </div>
            )}
          </section>
        ))}
      </div>
    </aside>
  );
}
