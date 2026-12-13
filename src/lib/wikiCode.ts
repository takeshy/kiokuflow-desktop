import { fromMarkdown } from "mdast-util-from-markdown";

// Use the Markdown parser's source offsets so code examples (including quoted
// fences and multi-backtick spans) and all unrelated formatting stay verbatim.
export function codeRanges(text: string) {
  const ranges: Array<[number, number]> = [];
  function visit(node: ReturnType<typeof fromMarkdown> | ReturnType<typeof fromMarkdown>["children"][number]) {
    if (node.type === "code" || node.type === "inlineCode") {
      const { start, end } = node.position!;
      ranges.push([start.offset!, end.offset!]);
    } else {
      if ("children" in node) node.children.forEach(visit);
    }
  }
  visit(fromMarkdown(text));
  return ranges;
}
