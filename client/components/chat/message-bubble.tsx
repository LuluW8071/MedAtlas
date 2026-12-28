"use client";

import { Check, Copy, CornerDownRight, Pencil, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { useMemo, useState } from "react";
import type { Citation, Message, Suggestion } from "@/lib/types";
import { Markdown } from "./markdown";
import { SourcePills } from "./message/source-pills";
import { ThinkingBlock } from "./message/thinking";
import { cleanResponseText } from "./message/text-utils";

const iconButton = "rounded-md p-1.5 pointer-coarse:p-3 text-muted hover:bg-sunken hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";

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
      {copied ? <Check className="h-[15px] w-[15px] text-accent" /> : <Copy className="h-[15px] w-[15px]" />}
    </button>
  );

  if (isUser) {
    return (
      <div className="animate-rise group flex flex-col items-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-sunken px-4 py-2.5 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
          {message.content}
        </div>
        <div className="flex pt-1 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
          <button type="button" className={iconButton} onClick={() => onEdit(message.content)} disabled={isBusy} title="Edit message" aria-label="Edit message">
            <Pencil className="h-[15px] w-[15px]" />
          </button>
          {copyButton}
        </div>
      </div>
    );
  }

  if (isStreaming && !message.content) return <ThinkingBlock message={message} isStreaming={isStreaming} />;
  // The request failed before any text arrived; the error is shown by the composer.
  if (!message.content) return null;

  const offered = message.suggestion ?? (isLatest ? suggestion : undefined);
  const citations = message.citations ?? [];
  const toggle = (value: "like" | "dislike") => setFeedback((current) => (current === value ? null : value));

  return (
    <div className="space-y-3">
      <ThinkingBlock message={message} isStreaming={isStreaming} />
      {body}
      {!isStreaming && (
        <>
          <div className="-ml-1.5 flex flex-wrap gap-0.5 items-center">
            {copyButton}
            <button type="button" className={`${iconButton} ${feedback === "like" ? "text-accent" : ""}`} onClick={() => toggle("like")} aria-pressed={feedback === "like"} aria-label="Good response" title="Good response">
              <ThumbsUp className="h-[15px] w-[15px]" fill={feedback === "like" ? "currentColor" : "none"} />
            </button>
            <button type="button" className={`${iconButton} ${feedback === "dislike" ? "text-danger" : ""}`} onClick={() => toggle("dislike")} aria-pressed={feedback === "dislike"} aria-label="Bad response" title="Bad response">
              <ThumbsDown className="h-[15px] w-[15px]" fill={feedback === "dislike" ? "currentColor" : "none"} />
            </button>
            {isLatest && (
              <button type="button" className={iconButton} onClick={onRegenerate} disabled={isBusy} title="Regenerate response" aria-label="Regenerate response">
                <RotateCcw className="h-[15px] w-[15px]" />
              </button>
            )}
            {isLatest && citations.length > 0 && message.seeMore !== "added" && (
              message.seeMore === "none" ? (
                <span className="px-2 text-sm text-muted">No further details found.</span>
              ) : (
                <button type="button" onClick={onSeeMore} disabled={isBusy} className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-sunken hover:text-ink disabled:opacity-50">
                  Tell me more
                </button>
              )
            )}
            <SourcePills sources={citations} onOpen={(index) => onOpenSource(citations, index)} />
          </div>
          {offered && (
            <button type="button" onClick={() => onFollowUp(offered.query)} disabled={isBusy} className="flex w-full items-start gap-3 rounded-lg border-t border-line px-1 pb-1 pt-4 text-left text-[15px] leading-snug text-coral rounded-t-none hover:underline hover:underline-offset-4 disabled:opacity-50">
              <CornerDownRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span><span className="sr-only">Ask next: </span>{offered.text}</span>
            </button>
          )}
        </>
      )}
    </div>
  );
}
