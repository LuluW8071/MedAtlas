"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { useShowReasoning } from "@/lib/show-reasoning";
import type { Message } from "@/lib/types";

/** Seconds (one decimal) since `startedAt`, ticking every 100ms while `active`. */
function useElapsedSeconds(startedAt: number | undefined, active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [active]);
  return startedAt ? Math.max(0, (now - startedAt) / 1000) : 0;
}

/** "Thinking 1.2s" while the router reasons (its reasoning tokens stream in below), "Thought for 1.2s" after. */
export function ThinkingBlock({ message, isStreaming }: { message: Message; isStreaming: boolean }) {
  const thinking = isStreaming && !!message.thinkingStartedAt && message.thinkingMs === undefined;
  const seconds = useElapsedSeconds(message.thinkingStartedAt, thinking);
  const [open, setOpen] = useState<boolean | undefined>(undefined);
  const [showReasoning] = useShowReasoning();
  const reasoning = showReasoning ? message.reasoning?.trim() : undefined;
  if (!thinking && message.thinkingMs === undefined && !reasoning) return null;

  // Open while thinking so tokens are seen live; collapsed once the answer starts, unless the user chose.
  const expanded = open ?? thinking;
  const label = thinking ? `Thinking ${seconds.toFixed(1)}s` : `Thought for ${((message.thinkingMs ?? 0) / 1000).toFixed(1)}s`;

  return (
    <div className={"w-fit max-w-full text-sm tabular-nums text-muted"}>
      {reasoning ? (
        <button type="button" onClick={() => setOpen(!expanded)} aria-expanded={expanded} className="flex items-center gap-1.5 hover:text-ink">
          {label}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "" : "-rotate-90"}`} />
        </button>
      ) : (
        <span className={thinking ? "text-shimmer" : ""}>{label}</span>
      )}
      {expanded && reasoning && (
        <div className="mt-2 max-w-[68ch] whitespace-pre-wrap rounded-lg bg-sunken px-4 py-3 text-sm leading-relaxed">
          {reasoning}
        </div>
      )}
    </div>
  );
}
