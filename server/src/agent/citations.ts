import type { RetrievedChunk } from '../service/retrieve.js';

export function formatRetrieval(chunks: RetrievedChunk[]): string {
  if (!chunks.length) return 'No retrieved evidence is available.';

  const seenImages = new Set<string>();
  const uniqueImages = (text: string) => text.replace(/!\[[^\]]*\]\(([^)\s]+)\)\n*/g, (match, ref: string) => {
    const file = ref.split('/').pop()!;
    if (seenImages.has(file)) return '';
    seenImages.add(file);
    return match;
  });

  return chunks
    .map(chunk => [
      `Source: ${chunk.topic} (score: ${chunk.score.toFixed(3)})`,
      chunk.subheadings.length ? `Sections: ${chunk.subheadings.join(' > ')}` : '',
      uniqueImages(chunk.text),
    ].filter(Boolean).join('\n'))
    .join('\n\n');
}
