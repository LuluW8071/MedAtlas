"use client";

import { CalendarClock, CalendarPlus, PanelLeft, Pill, SquarePen, Stethoscope } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AxolotlMood } from "@/components/axolotl";
import { useAgentChat } from "@/hooks/use-agent-chat";
import type { Citation } from "@/lib/types";
import { firstNameFromEmail } from "@/lib/chat/first-name";
import { Composer } from "./composer";
import { ConversationHistory } from "./conversation-history";
import { MessageBubble } from "./message-bubble";
import { SourcePanel } from "./source-panel";

const starters = [
  { icon: Stethoscope, label: "Symptoms", text: "What are the common symptoms of diabetes?" },
  { icon: Pill, label: "Treatment", text: "How is gout treated?" },
  { icon: CalendarPlus, label: "Book", text: "I'd like to book an appointment." },
  { icon: CalendarClock, label: "Change", text: "I need to reschedule or cancel my appointment." },
];

const isDesktop = () => window.matchMedia("(min-width: 64rem)").matches;
const headerButton = "rounded-lg p-2 text-muted hover:bg-sunken hover:text-ink pointer-coarse:p-3";

export function ChatShell({ email, conversationId, onLogout }: { email: string; conversationId?: string; onLogout: () => void }) {
  const chat = useAgentChat();
  const { messages, loading, suggestions, refreshConversations } = chat;
  const [loadError, setLoadError] = useState(false);
  const firstName = firstNameFromEmail(email);
  // Only rendered in the browser, after sign-in is confirmed, so reading the viewport here is safe.
  const [sidebarOpen, setSidebarOpen] = useState(isDesktop);
  const [panel, setPanel] = useState<{ sources: Citation[]; index: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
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

  // Follow the answer as it streams, unless the reader has scrolled up. A new message always scrolls down.
  useLayoutEffect(() => {
    followRef.current = true;
  }, [chat.threadId, messages.length]);
  useLayoutEffect(() => {
    const list = scrollRef.current;
    if (list && followRef.current) list.scrollTop = list.scrollHeight;
  }, [messages, loading]);

  const mood: AxolotlMood = chat.error || loadError ? "sad" : !loading ? "idle" : lastAssistant?.content ? "happy" : "thinking";
  const title = hasStarted ? (conversations.find((item) => item.threadId === chat.threadId)?.title ?? messages[0].content) : undefined;
  const closeDrawer = () => {
    if (!isDesktop()) setSidebarOpen(false);
  };

  const newChat = () => {
    setLoadError(false);
    window.history.replaceState(null, "", "/");
    chat.newChat();
    setPanel(null);
    closeDrawer();
  };

  return (
    <div className="flex h-dvh overflow-hidden">
      <ConversationHistory
        email={email}
        open={sidebarOpen}
        loading={!conversationsLoaded}
        conversations={conversations}
        activeId={chat.threadId}
        onDelete={chat.removeConversation}
        onClose={() => setSidebarOpen(false)}
        onNew={newChat}
        onLogout={onLogout}
        onSelect={(conversation) => {
          setLoadError(false);
          openConversation(conversation);
          setPanel(null);
          closeDrawer();
        }}
      />
      <main className={`flex min-w-0 flex-1 flex-col overflow-hidden bg-surface lg:my-2 lg:mr-2 lg:rounded-xl lg:border lg:border-line ${sidebarOpen ? "" : "lg:ml-2"}`} aria-label="Chat with MedAtlas">
        <header className={`flex h-12 shrink-0 items-center gap-1 px-2 ${hasStarted ? "border-b border-line" : ""}`}>
          {!sidebarOpen && (
            <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar" title="Open sidebar" className={headerButton}>
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <p className="min-w-0 flex-1 truncate px-2 text-sm font-medium">{title}</p>
          {!sidebarOpen && (
            <button type="button" onClick={newChat} aria-label="New chat" title="New chat" className={headerButton}>
              <SquarePen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </header>
        {hasStarted && (
          <div
            ref={scrollRef}
            onScroll={(event) => {
              const list = event.currentTarget;
              followRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
            }}
            // relative: keeps absolutely positioned children (sr-only labels) from stretching the page itself.
            className="thin-scrollbar relative min-h-0 flex-1 overflow-y-auto px-4 sm:px-6"
          >
            <div className="mx-auto max-w-[43rem] space-y-9 pb-8 pt-8">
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
            </div>
          </div>
        )}
        {linkLoading && !loadError && !hasStarted && (
          <div aria-hidden="true" className="mx-auto w-full max-w-[43rem] flex-1 px-4 pt-4 sm:px-6">
            <div className="ml-auto h-11 w-56 animate-pulse rounded-2xl bg-sunken" />
            <div className="mt-8 space-y-3">
              {[92, 78, 64].map((width) => (
                <div key={width} className="h-4 animate-pulse rounded bg-sunken" style={{ width: `${width}%` }} />
              ))}
            </div>
          </div>
        )}
        <div className={`px-4 sm:px-6 ${hasStarted || linkLoading ? "shrink-0" : "thin-scrollbar min-h-0 flex-1 overflow-y-auto"}`}>
          <div className={`mx-auto flex max-w-[43rem] flex-col ${hasStarted || linkLoading ? "pb-4" : "min-h-full justify-center pb-[10vh]"}`}>
            {hasStarted || linkLoading ? (
              <div className="flex min-h-13 items-center pr-28">
                {chat.error && <p role="alert" className="py-2 text-sm text-danger">{chat.error}</p>}
              </div>
            ) : (
              <div className="pb-7 pr-44 pt-12">
                <h1 className="text-[1.625rem] font-semibold leading-tight tracking-[-0.02em] text-balance">
                  {loadError ? "This chat isn’t available" : firstName ? `How can I help, ${firstName}?` : "How can I help?"}
                </h1>
                {loadError && <p className="mt-1.5 text-[15px] text-muted">It may have been deleted. You can start a new one below.</p>}
              </div>
            )}
            <Composer
              input={chat.input}
              loading={loading}
              mood={mood}
              large={!hasStarted && !linkLoading}
              onInputChange={chat.setInput}
              onSend={() => {
                setLoadError(false);
                void chat.send();
              }}
              onStop={chat.stop}
            />
            {!hasStarted && chat.error && <p role="alert" className="mt-3 text-sm text-danger">{chat.error}</p>}
            {!hasStarted && !linkLoading && !loadError && (
              <ul className="mt-5" aria-label="Suggestions">
                {starters.map(({ icon: Icon, label, text }) => (
                  <li key={text}>
                    <button type="button" onClick={() => void chat.send(text)} className="grid w-full grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-3 rounded-lg px-4 py-2.5 text-left text-sm hover:bg-sunken pointer-coarse:py-3.5 sm:grid-cols-[1rem_5.5rem_minmax(0,1fr)]">
                      <Icon className="h-4 w-4 text-muted" aria-hidden="true" />
                      <span className="hidden font-medium sm:block">{label}</span>
                      <span className="sm:text-muted">{text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </main>
      {panel && <SourcePanel key={panel.sources.map((source) => source.id).join("|")} sources={panel.sources} focusIndex={panel.index} onClose={() => setPanel(null)} />}
    </div>
  );
}
