import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { apiUrl } from "@/lib/types";
import { remarkFadeWords } from "./message/fade-words-plugin";

const components: Components = {
  p: ({ children }) => <div>{children}</div>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => <pre>{children}</pre>,
  img: ({ src }) => {
    if (typeof src !== "string" || !src || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return null;
    const url = `${apiUrl}/kb-images/${src.split("/").pop()}`;
    return (
      <span className="my-3 block w-fit max-w-full">
        <img src={url} alt="" loading="lazy" onError={(event) => { event.currentTarget.parentElement?.setAttribute("hidden", ""); }} className="max-h-80 max-w-full rounded-xl bg-white object-contain" />
      </span>
    );
  },
};

const remarkPlugins = [remarkGfm];
const streamingPlugins = [remarkGfm, remarkFadeWords];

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
