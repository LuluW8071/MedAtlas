"use client";

import { useEffect, useRef, useState } from "react";
import { Navbar } from "@/components/navbar";
import { useAgentChat } from "@/hooks/use-agent-chat";
import type { Citation } from "@/lib/types";
import { firstNameFromEmail } from "@/lib/chat/first-name";
import { Composer } from "./composer";
import { ConversationHistory } from "./conversation-history";
import { MessageBubble } from "./message-bubble";
import { SourcePanel } from "./source-panel";

const starterPrompts = [
  { label: "Book an appointment", text: "I'd like to book an appointment." },
  { label: "Reschedule or cancel", text: "I need to reschedule or cancel my appointment." },
  { label: "Ask about a condition", text: "What are the common symptoms of diabetes?" },
];

const chip =
  "rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 transition hover:border-[#1d76bc] hover:text-[#1d76bc] disabled:opacity-50 dark:border-zinc-700 dark:bg-[#1e1f20] dark:text-zinc-200 dark:hover:text-sky-300";

export function ChatShell({ email, conversationId, onLogout }: { email: string; conversationId?: string; onLogout: () => void }) {
  const chat = useAgentChat();
  const { messages, loading, suggestions, refreshConversations } = chat;
  const [loadError, setLoadError] = useState(false);
  const firstName = firstNameFromEmail(email);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [panel, setPanel] = useState<{ sources: Citation[]; index: number } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const hasStarted = messages.length > 0;
  const lastAssistant = [...messages].reverse().find((item) => item.role === "assistant");

  const { openConversation, conversations, conversationsLoaded } = chat;
  const [linkLoading, setLinkLoading] = useState(Boolean(conversationId));

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  useEffect(() => {
    if (!conversationId || !linkLoading || !conversationsLoaded) return;
    setLinkLoading(false);
    const found = conversations.find((item) => item.threadId === conversationId);
    if (found) openConversation(found);
    else setLoadError(true);
  }, [conversationId, linkLoading, conversations, conversationsLoaded, openConversation]);

  useEffect(() => {
    if (chat.messages.length > 0) window.history.replaceState(null, "", `/chat/${chat.threadId}`);
  }, [chat.messages.length, chat.threadId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const newChat = () => {
    setLoadError(false);
    window.history.replaceState(null, "", "/");
    chat.newChat();
    setPanel(null);
    setHistoryOpen(false);
  };

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-white dark:bg-black">
      <Navbar email={email} onToggleHistory={() => setHistoryOpen((open) => !open)} onNewChat={newChat} onLogout={onLogout} />
      <ConversationHistory
        open={historyOpen}
        loading={!conversationsLoaded}
        conversations={chat.conversations}
        activeId={chat.threadId}
        onDelete={chat.removeConversation}
        onClose={() => setHistoryOpen(false)}
        onNew={newChat}
        onSelect={(conversation) => {
          setLoadError(false);
          chat.openConversation(conversation);
          setPanel(null);
          setHistoryOpen(false);
        }}
      />
      <main className="relative z-10 flex min-h-0 flex-1" aria-label="Chat with MedAtlas">
        <div className="relative mx-auto flex min-h-0 min-w-0 w-full max-w-[54rem] flex-1 flex-col animate-scale-in">
          {!hasStarted && (
            <div className="pointer-events-none absolute left-1/2 top-[45%] z-0 hidden h-[650px] w-[1100px] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(ellipse_75%_65%_at_50%_50%,rgba(29,118,188,0.5)_0%,rgba(15,55,125,0.26)_42%,rgba(6,20,50,0.08)_60%,transparent_72%)] dark:block" />
          )}
          {loadError && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4">
              <p className="text-sm text-slate-600 dark:text-zinc-400">Could not load this chat. It may have been deleted.</p>
              <button type="button" onClick={newChat} className="rounded-xl bg-[#1d76bc] px-4 py-2 text-sm font-medium text-white hover:bg-[#2185d4]">
                Start new chat
              </button>
            </div>
          )}
          {linkLoading && !loadError && !hasStarted && (
            <div aria-hidden="true" className="flex flex-1 flex-col overflow-hidden px-4 pt-12 pb-6">
              <div className="ml-auto h-11 w-56 animate-pulse rounded-full bg-slate-200 dark:bg-zinc-800" />
              <div className="mt-8 space-y-3">
                {[92, 78, 64].map((width) => (
                  <div key={width} className="h-4 animate-pulse rounded bg-slate-200 dark:bg-zinc-800" style={{ width: `${width}%` }} />
                ))}
              </div>
            </div>
          )}
          {hasStarted && (
            <div className="thin-scrollbar z-10 min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pt-12 pb-6">
              {messages.map((message, index) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  isStreaming={loading && index === messages.length - 1}
                  isBusy={loading}
                  isLatest={message.id === lastAssistant?.id}
                  suggestion={suggestions[0]}
                  onEdit={chat.editMessage}
                  onRegenerate={chat.regenerate}
                  onFollowUp={(question) => void chat.send(question)}
                  onSeeMore={() => void chat.seeMore(message.id)}
                  onOpenSource={(sources, sourceIndex) => setPanel({ sources, index: sourceIndex })}
                />
              ))}
              <div ref={bottomRef} />
            </div>
          )}
          <div
            className={`relative z-20 flex flex-col items-center justify-center px-4 ${
              hasStarted ? "shrink-0 pt-3 pb-8 sm:pb-12" : "flex-1 -translate-y-14 sm:-translate-y-20"
            }`}
          >
            {!hasStarted && !loadError && !linkLoading && (
              <>
                <h1 className="mb-8 text-center text-2xl font-normal tracking-tight sm:text-3xl">{firstName ? `Hi ${firstName}, what can I help with?` : "What can I help with?"}</h1>
                <div className="mb-6 flex flex-wrap justify-center gap-2">
                  {starterPrompts.map((prompt) => (
                    <button key={prompt.label} type="button" className={chip} disabled={loading} onClick={() => void chat.send(prompt.text)}>
                      {prompt.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <Composer input={chat.input} loading={loading} onInputChange={chat.setInput} onSend={() => void chat.send()} onStop={chat.stop} />
            {chat.error && (
              <p role="alert" className="mt-3 text-sm text-rose-600 dark:text-rose-400">{chat.error}</p>
            )}
            <p className="mt-3 text-center text-xs text-slate-400 dark:text-zinc-500">
              MedAtlas can make mistakes. Verify important clinical information.
            </p>
          </div>
        </div>
        {panel && <SourcePanel key={panel.sources.map((source) => source.id).join("|")} sources={panel.sources} focusIndex={panel.index} onClose={() => setPanel(null)} />}
      </main>
    </div>
  );
}
