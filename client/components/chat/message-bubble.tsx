"use client";

import { Check, Copy, Pencil, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { useMemo, useState } from "react";
import type { Citation, Message, Suggestion } from "@/lib/types";
import { Markdown } from "./markdown";
import { AssistantResponseSkeleton } from "./message/response-skeleton";
import { SourcePills } from "./message/source-pills";
import { ThinkingBlock } from "./message/thinking";
import { cleanResponseText } from "./message/text-utils";

const iconButton =
  "cursor-pointer rounded-full p-1 transition-all hover:bg-slate-100 hover:text-slate-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-zinc-800/60 dark:hover:text-slate-200";

export function MessageBubble({
  message,
  isStreaming,
  isBusy,
  isLatest,
  suggestion,
  onEdit,
  onRegenerate,
  onFollowUp,
  onSeeMore,
  onOpenSource,
}: {
  message: Message;
  isStreaming: boolean;
  isBusy: boolean;
  isLatest: boolean;
  suggestion?: Suggestion;
  onEdit: (text: string) => void;
  onRegenerate: () => void;
  onFollowUp: (question: string) => void;
  onSeeMore: () => void;
  onOpenSource: (citations: Citation[], index: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<"like" | "dislike" | null>(null);
  const isUser = message.role === "user";
  const cleanText = useMemo(() => cleanResponseText(message.content), [message.content]);
  const body = useMemo(() => <Markdown text={cleanText} streaming={isStreaming} />, [cleanText, isStreaming]);

  function copy() {
    void navigator.clipboard.writeText(isUser ? message.content : cleanText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const copyButton = (
    <button type="button" className={iconButton} onClick={copy} title={isUser ? "Copy message" : "Copy response"} aria-label={isUser ? "Copy message" : "Copy response"}>
      {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
    </button>
  );

  if (isUser) {
    return (
      <div className="animate-message-from-chatbar flex flex-col items-end">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-3xl bg-[#282a2c] px-5 py-2.5 text-base leading-relaxed text-white shadow-xs sm:text-[15px]">
          {message.content}
        </div>
        <div className="flex items-center gap-2 pt-1 text-xs text-slate-400 dark:text-slate-500 sm:gap-3">
          <button type="button" className={iconButton} onClick={() => onEdit(message.content)} disabled={isBusy} title="Edit message" aria-label="Edit message">
            <Pencil className="h-4 w-4" />
          </button>
          {copyButton}
        </div>
      </div>
    );
  }

  if (isStreaming && !message.content) {
    return (
      <div className="animate-slide-up space-y-2">
        <ThinkingBlock message={message} isStreaming={isStreaming} />
        <AssistantResponseSkeleton />
      </div>
    );
  }

  const offered = message.suggestion ?? (isLatest ? suggestion : undefined);
  const citations = message.citations ?? [];
  const toggle = (value: "like" | "dislike") => setFeedback((current) => (current === value ? null : value));

  return (
    <div className="animate-slide-up w-full max-w-[90%] space-y-3">
      <ThinkingBlock message={message} isStreaming={isStreaming} />
      {body}
      {!isStreaming && isLatest && citations.length > 0 && message.seeMore !== "added" && (
        message.seeMore === "none" ? (
          <p className="text-sm text-slate-400 dark:text-slate-500">No further details found.</p>
        ) : (
          <button type="button" onClick={onSeeMore} disabled={isBusy} className="cursor-pointer text-sm text-[#1d76bc] transition hover:text-[#2185d4] disabled:cursor-not-allowed disabled:opacity-50 dark:text-sky-300">
            See more...
          </button>
        )
      )}
      {!isStreaming && offered && (
        <div className="border-t border-slate-200 pt-2 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => onFollowUp(offered.query)}
            disabled={isBusy}
            aria-label="Ask follow-up question"
            className="w-full cursor-pointer px-0.5 text-left text-sm leading-relaxed text-[#1d76bc] transition hover:text-[#2185d4] disabled:cursor-not-allowed disabled:opacity-50 dark:text-sky-300"
          >
            {offered.text}
          </button>
        </div>
      )}
      {!isStreaming && (
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-400 dark:text-slate-500 sm:gap-3">
          <button type="button" className={`${iconButton} ${feedback === "like" ? "text-emerald-500" : ""}`} onClick={() => toggle("like")} aria-label="Like response" title="Good response">
            <ThumbsUp className="h-4 w-4" fill={feedback === "like" ? "currentColor" : "none"} />
          </button>
          <button type="button" className={`${iconButton} ${feedback === "dislike" ? "text-rose-500" : ""}`} onClick={() => toggle("dislike")} aria-label="Dislike response" title="Bad response">
            <ThumbsDown className="h-4 w-4" fill={feedback === "dislike" ? "currentColor" : "none"} />
          </button>
          {isLatest && (
            <button type="button" className={iconButton} onClick={onRegenerate} disabled={isBusy} title="Regenerate response" aria-label="Regenerate response">
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {copyButton}
          <SourcePills sources={citations} onOpen={(index) => onOpenSource(citations, index)} />
        </div>
      )}
    </div>
  );
}
