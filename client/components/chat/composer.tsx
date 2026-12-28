"use client";

import { Axolotl, type AxolotlMood } from "@/components/axolotl";
import { ArrowUp, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";

function resizeTextarea(textarea: HTMLTextAreaElement) {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const max = 10 * rem;
  textarea.style.height = "0px";
  const contentHeight = textarea.scrollHeight;
  textarea.style.height = `${Math.max(3 * rem, Math.min(contentHeight, max))}px`;
  textarea.style.overflowY = contentHeight > max ? "auto" : "hidden";
}

export function Composer({
  input,
  loading,
  mood,
  large,
  onInputChange,
  onSend,
  onStop,
}: {
  input: string;
  loading: boolean;
  mood: AxolotlMood;
  /** Full-size mascot, for the empty chat. */
  large: boolean;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = input.trim().length > 0;

  useLayoutEffect(() => {
    if (ref.current) resizeTextarea(ref.current);
  }, [input]);

  useEffect(() => {
    if (!loading) ref.current?.focus();
  }, [loading]);

  return (
    <form
      className="relative w-full rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.12)] transition-colors focus-within:border-muted/50"
      onSubmit={(event) => {
        event.preventDefault();
        if (loading) onStop();
        else onSend();
      }}
    >
      <Axolotl mood={mood} gaze={input ? Math.min(input.length / 70, 1) : undefined} className={large ? "right-5 w-36" : "right-5 w-20"} />
      <textarea
        ref={ref}
        rows={1}
        value={input}
        aria-label="Message"
        placeholder="Ask about a condition or treatment"
        onChange={(event) => onInputChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!loading) onSend();
          }
        }}
        className="thin-scrollbar block max-h-40 min-h-12 w-full resize-none overflow-y-hidden bg-transparent px-4 pt-3.5 text-base outline-none placeholder:text-muted sm:text-[15px]"
      />
      <div className="flex items-center justify-between gap-3 p-2 pl-4">
        <p className="text-xs text-muted">Answers can be wrong. Check with a clinician.</p>
        <button
          type="submit"
          disabled={!loading && !canSend}
          aria-label={loading ? "Stop generating" : "Send message"}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink text-page transition-colors hover:bg-ink/85 disabled:bg-sunken disabled:text-muted pointer-coarse:h-11 pointer-coarse:w-11"
        >
          {loading ? <Square className="h-3 w-3 fill-current" aria-hidden="true" /> : <ArrowUp className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
    </form>
  );
}
