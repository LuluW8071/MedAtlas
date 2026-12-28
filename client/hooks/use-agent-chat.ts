"use client";

import { useCallback, useRef, useState } from "react";
import { apiUrl, type Citation, type Conversation, type Message, type Suggestion } from "@/lib/types";
import { reasoningOn } from "@/lib/show-reasoning";

export function makeId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

async function readAgentStream(
  response: Response,
  onToken: (token: string) => void,
  onReasoning: (token: string) => void,
  onCitations: (citations: Citation[]) => void,
  onSuggestions: (suggestions: Suggestion[]) => void,
  onReplace: (text: string) => void,
  onExtend: (text: string) => void = () => {},
  onAnswered: () => void = () => {},
): Promise<void> {
  if (!response.body) throw new Error("Agent returned no response stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedToken = false;

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop() ?? "";

    for (const event of events) {
      const eventType = event.match(/^event:\s*(.+)$/m)?.[1] ?? "message";
      const dataLine = event.match(/^data:\s*(.+)$/m)?.[1];
      if (!dataLine) continue;

      const payload = JSON.parse(dataLine) as {
        token?: string;
        response?: string;
        text?: string;
        error?: string;
        citations?: Citation[];
        suggestions?: Suggestion[];
      };
      if (eventType === "reasoning" && payload.token) onReasoning(payload.token);
      if (eventType === "token" && payload.token) {
        receivedToken = true;
        onToken(payload.token);
      }
      if (eventType === "answered") onAnswered();
      if (eventType === "replace" && payload.text) onReplace(payload.text);
      if (eventType === "extend" && payload.text) onExtend(payload.text);
      if (eventType === "error") throw new Error(payload.error ?? "Agent could not answer.");
      if ((eventType === "sources" || eventType === "done") && payload.citations) {
        onCitations(payload.citations);
      }
      if ((eventType === "suggestions" || eventType === "done") && payload.suggestions?.length) {
        onSuggestions(payload.suggestions);
      }
      if (eventType === "done" && payload.response && !receivedToken) {
        onToken(payload.response);
      }
    }

    if (done) break;
  }
}

export function useAgentChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [threadId, setThreadId] = useState(makeId);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsLoaded, setConversationsLoaded] = useState(false);
  const controller = useRef<AbortController | null>(null);
  /** Settles when the last request closes. The UI is free once the text is written, but the next request must wait for the thread to be saved. */
  const turn = useRef<Promise<void>>(Promise.resolve());
  const beginTurn = () => {
    const previous = turn.current;
    let settle = () => {};
    turn.current = new Promise<void>((resolve) => { settle = resolve; });
    return { previous, settle };
  };

  const refreshConversations = useCallback(async () => {
    try {
      const response = await fetch(`${apiUrl}/conversations`, { credentials: "include" });
      const data = (await response.json()) as { conversations?: Conversation[]; error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not load conversations.");
      setConversations(data.conversations ?? []);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load conversations.");
    } finally {
      setConversationsLoaded(true);
    }
  }, []);

  async function send(text?: string) {
    const message = (text ?? input).trim();
    if (!message || loading) return;

    setInput("");
    setError("");
    setSuggestions([]);
    setLoading(true);
    const abort = new AbortController();
    controller.current = abort;
    const { previous, settle } = beginTurn();
    const isCurrent = () => controller.current === abort;
    const assistantId = makeId();
    const patch = (change: (item: Message) => Message) =>
      setMessages((current) => current.map((item) => (item.id === assistantId ? change(item) : item)));
    setMessages((current) => [
      ...current,
      { id: makeId(), role: "user", content: message },
      { id: assistantId, role: "assistant", content: "", thinkingStartedAt: Date.now() },
    ]);

    try {
      await previous;
      const response = await fetch(`${apiUrl}/agent/invoke`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, threadId, reasoning: reasoningOn() }),
        signal: abort.signal,
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error ?? "Agent could not answer.");
      }
      await readAgentStream(
        response,
        (token) =>
          patch((item) => ({
            ...item,
            content: item.content + token,
            thinkingMs: item.thinkingMs ?? (item.thinkingStartedAt ? Date.now() - item.thinkingStartedAt : 0),
          })),
        (token) => patch((item) => ({ ...item, reasoning: (item.reasoning ?? "") + token })),
        (citations) => patch((item) => ({ ...item, citations })),
        (offered) => {
          if (isCurrent()) setSuggestions(offered);
          patch((item) => ({ ...item, suggestion: offered[0] }));
        },
        // Grounding withdrew the streamed answer: show the retraction and drop its sources.
        (text) => patch((item) => ({ ...item, content: text, citations: [] })),
        undefined,
        () => { if (isCurrent()) setLoading(false); },
      );
      void refreshConversations();
    } catch (requestError) {
      if (abort.signal.aborted) {
        setMessages((current) => current.filter((item) => !(item.id === assistantId && !item.content)));
        return;
      }
      setError(requestError instanceof Error ? requestError.message : "Connection failed.");
    } finally {
      if (isCurrent()) {
        controller.current = null;
        setLoading(false);
      }
      settle();
    }
  }

  /** See more: the server adds new detail to the thread's last answer; the text streams in as an `extend` event. */
  async function seeMore(messageId: string) {
    if (loading) return;
    setError("");
    setLoading(true);
    const abort = new AbortController();
    controller.current = abort;
    const { previous, settle } = beginTurn();
    const patch = (change: (item: Message) => Message) =>
      setMessages((current) => current.map((item) => (item.id === messageId ? change(item) : item)));
    let added = false;
    try {
      await previous;
      const response = await fetch(`${apiUrl}/agent/invoke`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "See more", threadId, expand: true }),
        signal: abort.signal,
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error ?? "Could not load more.");
      }
      await readAgentStream(
        response,
        () => {},
        () => {},
        (citations) => patch((item) => ({ ...item, citations })),
        () => {},
        () => {},
        (text) => {
          added = true;
          patch((item) => ({ ...item, content: `${item.content.trimEnd()}\n\n${text}` }));
        },
      );
      patch((item) => ({ ...item, seeMore: added ? "added" : "none" }));
    } catch (requestError) {
      if (!abort.signal.aborted) setError(requestError instanceof Error ? requestError.message : "Connection failed.");
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setLoading(false);
      }
      settle();
    }
  }

  function stop() {
    controller.current?.abort();
    void refreshConversations();
  }

  function editMessage(text: string) {
    setInput(text);
  }

  function regenerate() {
    if (loading) return;
    const lastUser = [...messages].reverse().find((item) => item.role === "user");
    if (!lastUser) return;
    const lastUserIndex = messages.lastIndexOf(lastUser);
    setMessages(messages.slice(0, lastUserIndex));
    void send(lastUser.content);
  }

  async function removeConversation(id: string) {
    const response = await fetch(`${apiUrl}/conversations/${id}`, { method: "DELETE", credentials: "include" });
    if (!response.ok) throw new Error("Could not delete chat. Please try again.");
    setConversations((current) => current.filter((item) => item.threadId !== id));
    if (id === threadId) newChat();
  }

  function newChat() {
    setMessages([]);
    setSuggestions([]);
    setThreadId(makeId());
    setInput("");
    setError("");
  }

  function openConversation(conversation: Conversation) {
    setMessages(conversation.messages);
    setSuggestions([]);
    setThreadId(conversation.threadId);
    setError("");
  }

  return {
    messages, input, setInput, loading, error, suggestions, threadId,
    conversations, conversationsLoaded, refreshConversations, send, seeMore, stop, editMessage, regenerate,
    removeConversation, newChat, openConversation,
  };
}
