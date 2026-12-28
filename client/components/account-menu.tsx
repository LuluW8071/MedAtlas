"use client";

import { ChevronsUpDown, LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShowReasoning } from "@/lib/show-reasoning";
import { ThemeToggle } from "./theme-toggle";

export function AccountMenu({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [showReasoning, setShowReasoning] = useShowReasoning();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      {open && (
        <div className="animate-rise absolute inset-x-0 bottom-full mb-2 rounded-xl border border-line bg-surface p-1.5 text-sm shadow-xl shadow-black/10">
          <div className="flex items-center justify-between py-1 pl-3 pr-1">
            <span>Theme</span>
            <ThemeToggle />
          </div>
          <div className="flex items-center justify-between py-2 pl-3 pr-2">
            <span>
              Show reasoning
              <span className="block text-xs text-muted">Thinks first, so replies are slower</span>
            </span>
            <button type="button" role="switch" aria-checked={showReasoning} aria-label="Show reasoning" onClick={() => setShowReasoning(!showReasoning)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${showReasoning ? "bg-ink" : "bg-muted/60"}`}>
              <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-surface transition-transform ${showReasoning ? "translate-x-4" : ""}`} />
            </button>
          </div>
          <button type="button" onClick={onLogout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-danger hover:bg-danger-soft">
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="Account and settings" className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-sm hover:bg-ink/5">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-ink text-xs font-semibold uppercase text-page" aria-hidden="true">{email.charAt(0)}</span>
        <span className="min-w-0 flex-1 truncate">{email}</span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      </button>
    </div>
  );
}
