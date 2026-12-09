export const agentConfig = {
  clarify: { enabled: true },
  followup: { enabled: true, count: 1 },
  /** Gemini Decisions groundedness check on each knowledge-base answer; needs GEMINI_API_KEYS. */
  grounding: { enabled: true },
  refiner: { enabled: true },
  semanticCache: { enabled: true, threshold: 0.92 },
} as const;
