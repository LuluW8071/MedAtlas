"use client";

import { createPortal } from "react-dom";
import type { Conversation } from "@/lib/types";

export function DeleteChatDialog({
  target,
  deleting,
  error,
  onCancel,
  onConfirm,
}: {
  target: Conversation;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="animate-modal-backdrop-in fixed inset-0 z-50 grid h-dvh w-screen place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-chat-title"
        className="animate-modal-content-in w-full max-w-[calc(100vw-2rem)] min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950 sm:max-w-sm"
      >
        <h3 id="delete-chat-title" className="text-base font-semibold text-slate-900 dark:text-white">Delete chat?</h3>
        <p className="mt-2 break-words text-sm leading-6 text-slate-600 [overflow-wrap:anywhere] dark:text-zinc-400">
          This will permanently delete <strong>{target.title}</strong> and its messages.
        </p>
        {error && <p role="alert" className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" disabled={deleting} onClick={onCancel} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900">
            Cancel
          </button>
          <button type="button" disabled={deleting} onClick={onConfirm} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">
            {deleting ? "Deleting…" : "Delete chat"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
