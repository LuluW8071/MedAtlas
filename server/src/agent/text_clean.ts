/** Em and en dashes read as machine-written; swap them for a plain hyphen. Safe per streamed token. */
export const noDashes = (text: string): string => text.replace(/[–—]/g, '-');

/** Drops "Note:", "Warning:", "Caution:" and "Important:" labels (plain or bold) at the start of a line or blockquote, keeping the sentence. */
export const stripLabels = (text: string): string =>
  text.replace(/^([ \t]*(?:>[ \t]*)*)(?:\*\*|__)?(?:Note|Warning|Caution|Important)(?:\*\*|__)?\s*:(?:\*\*|__)?[ \t]*/gim, '$1');

/** Leaked reasoning: drops everything up to a stray closing think tag, and any leftover tag. */
export const stripThink = (text: string): string => text.replace(/^[\s\S]*<\/think>/i, '').replace(/<\/?think>/gi, '').trimStart();

export const cleanAnswer = (text: string): string => stripLeadBold(stripLabels(noDashes(stripThink(text))));

const IMAGE_LINE = /!\[[^\]]*\]\(([^)\s]+)\)\n*/g;
const imageFile = (ref: string) => ref.split('/').pop()!.replace(/^page_/, '');

/** Removes figures the user already saw in earlier answers of this chat. */
export const dropSeenImages = (text: string, earlier: string[]): string => {
  const seen = new Set(earlier.flatMap(t => [...t.matchAll(IMAGE_LINE)].map(m => imageFile(m[1]))));
  return text.replace(IMAGE_LINE, (match, ref: string) => (seen.has(imageFile(ref)) ? '' : match));
};

/** Un-bolds a label or key word at the start of a paragraph, bullet or numbered item (it reads as a heading). Keeps mid-sentence bold. */
export const stripLeadBold = (text: string): string =>
  text.replace(/^([ \t]*(?:>[ \t]*)*(?:(?:[-*+]|\d+[.)])[ \t]+)?)\*\*([^*\n]+?)\*\*(?=\s*[:.\-,]|\s|$)/gm, '$1$2');
