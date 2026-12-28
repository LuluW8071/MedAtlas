"use client";

import { useEffect, useRef } from "react";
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="delete-chat-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!deleting) onCancel();
      }}
      className="m-auto w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-line bg-surface p-6 text-ink backdrop:bg-black/45"
    >
      <h3 id="delete-chat-title" className="font-semibold">Delete this chat?</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">
        “{target.title}” and all its messages will be gone for good.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" disabled={deleting} onClick={onCancel} className="rounded-lg px-3.5 py-2 text-sm font-medium hover:bg-sunken disabled:opacity-50">
          Cancel
        </button>
        <button type="button" disabled={deleting} onClick={onConfirm} className="rounded-lg bg-danger px-3.5 py-2 text-sm font-medium text-surface hover:opacity-90 disabled:opacity-50">
          {deleting ? "Deleting…" : "Delete chat"}
        </button>
      </div>
    </dialog>
  );
}
