export const KS = [1, 3, 5, 10, 15] as const;
export type K = (typeof KS)[number];
export const DIFFICULTIES = ["easy", "medium", "hard", "variational", "combined"] as const;

export interface ExpectedChunk {
  chunkId: string;
  topic: string;
  subheadings: string[];
  pageStart: number | null;
  pageEnd: number | null;
  rank: number;
  snippet: string;
}

export interface RetrievedChunk {
  rank: number;
  chunkId: string;
  topic: string;
  subheadings: string[];
  pageStart: number | null;
  score: number;
  relevant: boolean;
  snippet: string;
}

export interface EvalQuery {
  id: string;
  query: string;
  difficulty: string;
  category: string;
  topic: string;
  docIds: string[];
  chunkIds: string[];
  pages: number[];
  answer: string;
  evidence: { chunkId: string; quote: string }[];
  metadata: Record<string, unknown>;
  expected: ExpectedChunk[];
  retrieved: RetrievedChunk[];
  metrics?: Record<string, { recall: number; mrr: number; hit: boolean }>;
  latencyMs?: number;
}

export interface EvalResults {
  schemaVersion: number;
  kind: string;
  datasetVersion: string;
  generatedAt: string;
  config: { collection: string; pipeline: string; rerank: boolean; ks: number[]; topK: number; embeddingModel?: string };
  queries: EvalQuery[];
}

export type Status = "hit" | "partial" | "miss";
export type FailureReason = "wrong_section" | "topic_miss" | "partial_multi";

export interface ScoredQuery {
  q: EvalQuery;
  ranks: number[];
  firstRank: number;
  recall: Record<K, number>;
  mrr: Record<K, number>;
  hit: Record<K, boolean>;
  status: Status;
  failure?: FailureReason;
  multi: boolean;
}

export interface Aggregate {
  n: number;
  recall: Record<K, number>;
  mrr: Record<K, number>;
  hitRate: Record<K, number>;
}
