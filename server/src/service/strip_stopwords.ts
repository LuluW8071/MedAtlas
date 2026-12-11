/** Drop low-information words to save tokens. Only lowercase function words are removed: capitalised words, numbers, quotes, code, image lines, negations, comparisons, quantifiers, modals, conditionals and direction words are never touched. */
const STOP = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'by', 'for', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'it', 'its', 'this', 'that', 'these', 'those', 'as', 'and', 'also', 'there', 'their', 'they', 'them', 'he', 'she',
  'his', 'her', 'which', 'who', 'whom', 'has', 'have', 'had', 'do', 'does', 'did', 'so', 'such', 'very', 'just',
]);

// Words in STOP are never negations, comparisons, quantifiers, modals, conditionals or directions (no, not, than, all, can, if, from, to, before, after, ... are absent by construction).
const PROTECTED = /("[^"]*"|`[^`]*`|!\[[^\]]*\]\([^)]*\))/;

export function stripStopWords(text: string): string {
  return text
    .split(PROTECTED)
    .map((part, index) => index % 2 ? part : part.replace(/(?<![\w'-])[a-z]+(?![\w'-])/g, word => STOP.has(word) ? '' : word))
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?)])/g, '$1')
    .replace(/^[ \t]+|[ \t]+$/gm, '');
}
