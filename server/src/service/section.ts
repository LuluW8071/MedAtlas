import { env } from '../config/env.js';
import { qdrant } from './clients/qdrant_client.js';
import type { RetrievedChunk } from './retrieve.js';

const MAX_SECTION_CHUNKS = 8;

/** Join one section's chunks in order, dropping the repeated topic and section headings each chunk carries. */
function joinSection(texts: string[]): string {
  return texts
    .map((text, i) => i === 0 ? text : text.replace(/^# .*\n(## .*\n+)?/, ''))
    .join('\n\n');
}

/** Retrieve by chunk, answer from the whole section: swap each hit for its full section, one entry per section. */
export async function expandToSections(chunks: RetrievedChunk[]): Promise<RetrievedChunk[]> {
  const sections = new Map<string, RetrievedChunk>();
  for (const chunk of chunks) {
    const key = `${chunk.topic}\n${chunk.subheadings[0] ?? ''}`;
    if (!sections.has(key)) sections.set(key, chunk);
  }

  return Promise.all([...sections.values()].map(async chunk => {
    const heading = chunk.subheadings[0];
    if (!heading) return chunk;
    const { points } = await qdrant.scroll(env.qdrantCollection, {
      filter: { must: [{ key: 'topic', match: { value: chunk.topic } }, { key: 'subheadings', match: { value: heading } }] },
      limit: MAX_SECTION_CHUNKS,
      with_payload: ['text', 'chunk_index'],
      with_vector: false,
    });
    if (points.length <= 1) return chunk;
    const ordered = points.sort((a, b) => Number(a.payload?.chunk_index) - Number(b.payload?.chunk_index));
    return { ...chunk, text: joinSection(ordered.map(point => String(point.payload?.text))) };
  }));
}
