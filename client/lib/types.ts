export type Citation = {
  id: string;
  score: number;
  text: string;
  topic: string;
  subheadings: string[];
  parts: number;
};

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  /** Router reasoning tokens streamed before the answer; live only, not persisted. */
  reasoning?: string;
  thinkingStartedAt?: number;
  thinkingMs?: number;
  /** Follow-up offered after this answer; kept so earlier answers still show theirs. */
  suggestion?: Suggestion;
  /** See more already used on this answer, and whether it found anything to add. */
  seeMore?: "added" | "none";
};

/** Follow-up chip: `text` is the conversational label shown, `query` is the real question a click sends. */
export type Suggestion = { text: string; query: string };

export type Conversation = {
  threadId: string;
  title: string;
  updatedAt: number;
  messages: Message[];
};

export const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
