export function cleanResponseText(content: string): string {
  return content.replace(/\n\s*\n\s*\n/g, "\n\n").trim();
}
