export interface KnowledgeBaseSection {
  topicTitle: string;
  heading: string;
  content: string;
  wordCount: number;
}

export interface KnowledgeBaseTopic {
  title: string;
  sections: KnowledgeBaseSection[];
}

export interface KnowledgeBaseChunk {
  index: number;
  topicTitle: string;
  sections: string[];
  content: string;
  wordCount: number;
  hasOverlap: boolean;
  metadata: Record<string, unknown>;
}
