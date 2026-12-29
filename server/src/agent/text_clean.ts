export const noDashes = (text: string): string => text.replace(/[–—]/g, '-');

export const stripLabels = (text: string): string =>
  text.replace(/^([ \t]*(?:>[ \t]*)*)(?:\*\*|__)?(?:Note|Warning|Caution|Important)(?:\*\*|__)?\s*:(?:\*\*|__)?[ \t]*/gim, '$1');

export const stripThink = (text: string): string => text.replace(/^[\s\S]*<\/think>/i, '').replace(/<\/?think>/gi, '').trimStart();

export const cleanAnswer = (text: string): string => stripLeadBold(stripLabels(noDashes(stripThink(text))));

const IMAGE_LINE = /!\[[^\]]*\]\(([^)\s]+)\)\n*/g;
const imageFile = (ref: string) => ref.split('/').pop()!.replace(/^page_/, '');

export const dropSeenImages = (text: string, earlier: string[]): string => {
  const seen = new Set(earlier.flatMap(t => [...t.matchAll(IMAGE_LINE)].map(m => imageFile(m[1]))));
  return text.replace(IMAGE_LINE, (match, ref: string) => (seen.has(imageFile(ref)) ? '' : match));
};

export const stripLeadBold = (text: string): string =>
  text.replace(/^([ \t]*(?:>[ \t]*)*(?:(?:[-*+]|\d+[.)])[ \t]+)?)\*\*([^*\n]+?)\*\*(?=\s*[:.\-,]|\s|$)/gm, '$1$2');
