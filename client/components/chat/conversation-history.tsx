"use client";

import { PanelLeft, Search, SquarePen, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import mark from "@/app/icon.svg";
import { AccountMenu } from "@/components/account-menu";
import { formatWhen, getHistoryGroup, HISTORY_GROUPS } from "@/lib/chat/history-groups";
import type { Conversation } from "@/lib/types";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { HistorySkeleton } from "./history-skeleton";

export function ConversationHistory({
  email,
  open,
  loading,
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onClose,
  onLogout,
}: {
  email: string;
  open: boolean;
  loading: boolean;
  conversations: Conversation[];
  activeId: string;
  onSelect: (conversation: Conversation) => void;
  onNew: () => void;
  onDelete: (threadId: string) => Promise<void>;
  onClose: () => void;
  onLogout: () => void;
}) {
  const [search, setSearch] = useState("");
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
      {open && <button type="button" aria-label="Close sidebar" onClick={onClose} className="fixed inset-0 z-30 bg-black/40 lg:hidden" />}
      <aside
        aria-label="Chats"
        inert={!open}
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(16.5rem,calc(100vw-3rem))] shrink-0 flex-col bg-page transition-transform duration-300 ease-out lg:static lg:transition-none ${open ? "translate-x-0" : "-translate-x-full lg:hidden"}`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 pl-4 pr-2">
          <Image src={mark} alt="" width={22} height={22} />
          <span className="flex-1 text-[15px] font-semibold tracking-tight">MedAtlas</span>
          <button type="button" onClick={onClose} aria-label="Close sidebar" title="Close sidebar" className="rounded-lg p-2.5 text-muted hover:bg-ink/5 hover:text-ink">
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="shrink-0 space-y-0.5 px-2 pb-2 text-sm">
          <button type="button" onClick={onNew} className="flex h-9 pointer-coarse:h-11 w-full items-center gap-3 rounded-lg px-2.5 font-medium hover:bg-ink/5">
            <SquarePen className="h-4 w-4 shrink-0" aria-hidden="true" /> New chat
          </button>
          <label className="flex h-9 pointer-coarse:h-11 cursor-text items-center gap-3 rounded-lg px-2.5 hover:bg-ink/5 focus-within:bg-ink/5">
            <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats" aria-label="Search chats" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink" />
          </label>
        </div>
        <nav aria-label="Chat history" className="thin-scrollbar relative min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {loading && <div className="pt-3"><HistorySkeleton /></div>}
          {!loading && visible.length === 0 && (
            <p className="px-2.5 pt-4 text-sm leading-relaxed text-muted">{search ? `No chats match “${search}”.` : "Your chats will be kept here."}</p>
          )}
          {groups.map((group) => (
            <section key={group.label} aria-labelledby={`history-${group.label}`} className="pt-4">
              <h3 id={`history-${group.label}`} className="px-2.5 pb-1 text-xs font-medium text-muted">{group.label}</h3>
              {group.items.map((conversation) => {
                const active = conversation.threadId === activeId;
                return (
                  <div key={conversation.threadId} className={`group relative mb-0.5 rounded-lg ${active ? "bg-surface shadow-[0_0_0_1px_var(--line),0_1px_2px_rgb(0_0_0/0.05)]" : "hover:bg-ink/5"}`}>
                    <button type="button" onClick={() => onSelect(conversation)} aria-current={active ? "page" : undefined} title={conversation.title} className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left pointer-coarse:h-11 pointer-coarse:pr-12">
                      <span className={`min-w-0 flex-1 truncate text-sm ${active ? "font-semibold" : ""}`}>{conversation.title}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted group-focus-within:opacity-0 group-hover:opacity-0 pointer-coarse:opacity-100!">{formatWhen(conversation.updatedAt)}</span>
                    </button>
                    {/* Takes the place of the time on hover or focus; always shown on touch. */}
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(conversation);
                      }}
                      aria-label={`Delete ${conversation.title}`}
                      title="Delete chat"
                      className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-md text-muted opacity-0 hover:bg-danger-soft hover:text-danger group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:inset-y-0 pointer-coarse:right-0 pointer-coarse:h-full pointer-coarse:w-11 pointer-coarse:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </section>
          ))}
        </nav>
        <div className="shrink-0 p-2">
          <AccountMenu email={email} onLogout={onLogout} />
        </div>
      </aside>
      {deleteTarget && <DeleteChatDialog target={deleteTarget} deleting={deleting} error={deleteError} onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
    </>
  );
}
