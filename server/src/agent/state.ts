import { Annotation, MessagesAnnotation } from '@langchain/langgraph';
import type { RetrievedChunk } from '../service/retrieve.js';

export const AgentState = Annotation.Root({
  ...MessagesAnnotation.spec,
  retrievedContext: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  refinedContext: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  grounding: Annotation<'' | 'supported' | 'not_supported' | 'unverified'>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  retraction: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  citations: Annotation<RetrievedChunk[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  route: Annotation<'' | 'cache_hit' | 'chitchat' | 'knowledge_base' | 'appointment' | 'clarify'>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  query: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  topicName: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  followups: Annotation<string[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  followupLabels: Annotation<string[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  answeredQueries: Annotation<string[]>({
    reducer: (current, update) => [...current, ...update].slice(-20),
    default: () => [],
  }),
  followupTopics: Annotation<string[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  scopeTopics: Annotation<string[]>({
    reducer: (_, update) => update,
    default: () => [],
  }),
  firstTurn: Annotation<boolean>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  truncated: Annotation<boolean>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  historySummary: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  summaryThroughId: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
  clarifyAssumption: Annotation<boolean>({
    reducer: (_, update) => update,
    default: () => false,
  }),
  guardrailNotice: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),
});

export type AgentState = typeof AgentState.State;
