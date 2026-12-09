/** Em and en dashes read as machine-written; swap them for a plain hyphen. Safe per streamed token. */
export const noDashes = (text: string): string => text.replace(/[–—]/g, '-');
