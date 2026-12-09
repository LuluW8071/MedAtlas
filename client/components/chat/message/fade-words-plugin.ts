interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
}

const WORD = /\S+\s*|\s+/g;

export function remarkFadeWords() {
  return (tree: MdNode) => {
    const walk = (node: MdNode) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child.type === "text" && child.value) {
          return (child.value.match(WORD) ?? []).map((word) => ({
            type: "span",
            data: { hName: "span", hProperties: { className: ["stream-word"] } },
            children: [{ type: "text", value: word }],
          }));
        }
        if (child.type !== "code" && child.type !== "inlineCode") walk(child);
        return [child];
      });
    };
    walk(tree);
  };
}
