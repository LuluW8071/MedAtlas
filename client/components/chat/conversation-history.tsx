"use client";

import { MessageCircle, Search, SquarePen, Trash2 } from "lucide-react";
import { useState } from "react";
import { getHistoryGroup, HISTORY_GROUPS } from "@/lib/chat/history-groups";
import type { Conversation } from "@/lib/types";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { HistorySkeleton } from "./history-skeleton";

export function ConversationHistory({
  open,
  loading,
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onClose,
}: {
  open: boolean;
  loading: boolean;
  conversations: Conversation[];
  activeId: string;
  onSelect: (conversation: Conversation) => void;
  onNew: () => void;
  onDelete: (threadId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(deleteTarget.threadId);
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete chat. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  const visible = [...conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((conversation) => conversation.title.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = HISTORY_GROUPS.map((label) => ({
    label,
    items: visible.filter((conversation) => getHistoryGroup(conversation.updatedAt) === label),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      {open && <button type="button" aria-label="Close history" onClick={onClose} className="fixed inset-0 z-30 bg-slate-950/20" />}
      <aside
        aria-label="Conversation history"
        inert={!open}
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(320px,calc(100vw-1rem))] flex-col border-r border-slate-200 bg-white py-5 pl-4 pr-0 shadow-2xl transition-transform duration-300 ease-out dark:border-zinc-800 dark:bg-zinc-950 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="mb-6 flex min-h-10 items-center justify-between gap-2 px-2">
          <h2 className="rounded-lg p-2 text-slate-700 dark:text-slate-200" title="Chat history">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
            <span className="sr-only">Chat history</span>
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onNew} aria-label="New chat" title="New chat" className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100">
              <SquarePen className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setSearchOpen((value) => !value)} aria-label="Search chats" aria-expanded={searchOpen} title="Search chats" className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className={`shrink-0 overflow-hidden transition-all duration-300 ease-in-out ${searchOpen ? "mb-5 max-h-16 translate-y-0 opacity-100" : "pointer-events-none mb-0 max-h-0 -translate-y-2 opacity-0"}`}>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search chats"
            aria-label="Search chats"
            disabled={!searchOpen}
            className="h-10 w-full rounded-xl border border-transparent bg-slate-100 px-3 text-sm outline-none transition focus:border-[#1d76bc] focus:ring-2 focus:ring-[#1d76bc]/20 dark:bg-zinc-900 dark:focus:border-sky-400"
          />
        </div>
        <div className="thin-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto">
          {loading && <HistorySkeleton count={7} />}
          {!loading && visible.length === 0 && (
            <p className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{search ? "No matching chats." : "No conversations yet."}</p>
          )}
          {groups.map((group) => (
            <section key={group.label} aria-labelledby={`history-${group.label}`}>
              <h3 id={`history-${group.label}`} className="mb-2 mt-5 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#1d76bc] first:mt-2 dark:text-sky-300">
                {group.label}
              </h3>
              {group.items.map((conversation) => {
                const active = conversation.threadId === activeId;
                return (
                  <div
                    key={conversation.threadId}
                    className={`group flex h-11 w-full items-center rounded-xl text-sm transition-colors ${
                      active
                        ? "bg-[#d9ebf9] font-semibold text-[#1d76bc] ring-1 ring-inset ring-[#1d76bc]/15 dark:bg-[#1d76bc]/35 dark:text-sky-300 dark:ring-sky-300/20"
                        : "text-slate-600 hover:bg-[#e9f3fc] hover:text-[#1d76bc] dark:text-zinc-400 dark:hover:bg-[#1d76bc]/15 dark:hover:text-sky-300"
                    }`}
                  >
                    <button type="button" onClick={() => onSelect(conversation)} aria-current={active ? "page" : undefined} title={conversation.title} className="min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left">
                      {conversation.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(conversation);
                      }}
                      aria-label={`Delete ${conversation.title}`}
                      title="Delete chat"
                      className="mr-1 shrink-0 rounded-lg p-2 text-slate-400 transition hover:bg-rose-100 hover:text-rose-600 group-focus-within:opacity-100 group-hover:opacity-100 dark:text-zinc-500 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 [@media(hover:hover)]:opacity-0"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </aside>
      {deleteTarget && <DeleteChatDialog target={deleteTarget} deleting={deleting} error={deleteError} onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </>
  );
}
