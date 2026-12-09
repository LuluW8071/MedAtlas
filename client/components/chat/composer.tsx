"use client";

import { ArrowUp, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const PLACEHOLDERS = [
  "Ask a medical question...",
  "Book an appointment...",
  "Ask about symptoms or treatments...",
  "Reschedule or cancel an appointment...",
];

function resizeTextarea(textarea: HTMLTextAreaElement) {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const max = 8 * rem;
  textarea.style.height = "0px";
  const contentHeight = textarea.scrollHeight;
  textarea.style.height = `${Math.max(2.5 * rem, Math.min(contentHeight, max))}px`;
  textarea.style.overflowY = contentHeight > max ? "auto" : "hidden";
}

export function Composer({
  input,
  loading,
  onInputChange,
  onSend,
  onStop,
}: {
  input: string;
  loading: boolean;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [placeholder, setPlaceholder] = useState(PLACEHOLDERS[0]);
  const canSend = input.trim().length > 0;

  useEffect(() => {
    setPlaceholder(PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)]);
  }, []);

  useLayoutEffect(() => {
    if (ref.current) resizeTextarea(ref.current);
  }, [input]);

  useEffect(() => {
    if (!loading) ref.current?.focus();
  }, [loading]);

  return (
    <div className="relative w-full max-w-3xl">
      <div className="rounded-3xl">
        <form
          className="flex w-full items-end justify-between gap-3 rounded-3xl bg-white py-2 pl-7 pr-2 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_24px_rgba(0,0,0,0.06)] dark:bg-[#1e1f20]"
          onSubmit={(event) => {
            event.preventDefault();
            if (loading) onStop();
            else onSend();
          }}
        >
          <textarea
            ref={ref}
            rows={1}
            value={input}
            disabled={loading}
            aria-label="Message"
            placeholder={placeholder}
            onChange={(event) => onInputChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (!loading) onSend();
              }
            }}
            className="max-h-32 min-h-10 flex-1 resize-none overflow-y-hidden bg-transparent py-2 text-base outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!loading && !canSend}
            aria-label={loading ? "Stop generating" : "Send message"}
            className={`mb-1 shrink-0 rounded-full p-2 transition-[background-color,opacity,color,transform] duration-200 ease-out active:scale-95 ${
              loading || canSend ? "bg-[#1d76bc] text-white hover:bg-[#2185d4]" : "text-slate-400 opacity-40"
            }`}
          >
            {loading ? <Square className="h-4 w-4 fill-current" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
