import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { apiUrl } from "@/lib/types";
import { remarkFadeWords } from "./message/fade-words-plugin";

// Stable across renders: a fresh map would remount every custom element.
const components: Components = {
  p: ({ children }) => <div>{children}</div>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-slate-200 shadow-xs dark:border-zinc-800">
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => <pre>{children}</pre>,
  // Chunk images are stored as `images/<file>`; the server serves them from /kb-images.
  img: ({ src, alt }) => {
    if (typeof src !== "string" || !src) return null;
    const url = /^https?:\/\//.test(src) ? src : `${apiUrl}/kb-images/${src.split("/").pop()}`;
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="my-3 block w-fit max-w-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt ?? ""} loading="lazy" onError={(event) => { event.currentTarget.parentElement?.setAttribute("hidden", ""); }} className="max-h-80 max-w-full rounded-lg border border-slate-200 bg-white object-contain dark:border-zinc-800" />
        {alt && alt !== "figure" && <span className="mt-1 block text-xs text-slate-500 dark:text-zinc-400">{alt}</span>}
      </a>
    );
  },
};

const remarkPlugins = [remarkGfm];
const streamingPlugins = [remarkGfm, remarkFadeWords];

/** Keep the first copy of each figure; small writer models sometimes repeat the same image line. */
function dropRepeatedImages(text: string): string {
  const seen = new Set<string>();
  return text.replace(/!\[[^\]]*\]\(([^)\s]+)\)[ \t]*\n?/g, (match, ref: string) => {
    const file = (ref.split("/").pop() ?? ref).replace(/^page_/, "");
    if (seen.has(file)) return "";
    seen.add(file);
    return match;
  });
}

export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="prose-markdown min-w-0 break-words">
      <ReactMarkdown remarkPlugins={streaming ? streamingPlugins : remarkPlugins} components={components}>
        {dropRepeatedImages(text)}
      </ReactMarkdown>
    </div>
  );
}
