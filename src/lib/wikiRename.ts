import { codeRanges } from "./wikiCode";
import { resolveWikiTarget, wikiTargetForFile, type WikiFile } from "./wikiLinks";

// Resolve against the original tree once, then format using the final tree.
// This avoids cascading replacements during a bulk rename or partial failure.
export function wikiLinkRewriter(files: WikiFile[], renamed: ReadonlyMap<string, string>) {
  const after = files.map(file => {
    const path = renamed.get(file.id);
    return path ? { ...file, path, name: path.split("/").pop()! } : file;
  });
  const byId = new Map(after.map(file => [file.id, file]));
  return (text: string) => {
    if (!text.includes("[[")) return text;
    let ranges: ReturnType<typeof codeRanges> | undefined;
    let cursor = 0;
    return text.replace(/\[\[([^[\]|#\r\n]+)((?:[#|][^\]\r\n]*)?)\]\]/g,
      (link, raw: string, suffix: string, start: number) => {
        const target = raw.trim();
        const file = resolveWikiTarget(files, target);
        if (!file) return link;
        const next = byId.get(file.id)!;
        const qualified = target.includes("/");
        const sameSpelling = qualified ? file.path === next.path : file.name === next.name;
        if (sameSpelling && resolveWikiTarget(after, target)?.id === file.id) return link;
        const keepExtension = /\.md$/i.test(target);
        let replacement = wikiTargetForFile(after, next, keepExtension);
        if (qualified) {
          replacement = keepExtension ? next.path : next.path.replace(/\.md$/i, "");
          if (!replacement.includes("/") && resolveWikiTarget(after, replacement) === null) replacement = "./" + replacement;
        }
        if (resolveWikiTarget(after, replacement)?.id !== file.id || /[[\]#|\r\n]/.test(replacement)) return link;
        if (target === replacement) return link;
        if (text[start - 1] === "\\") return link;
        ranges ??= codeRanges(text);
        while (cursor < ranges.length && ranges[cursor][1] <= start) cursor++;
        if (cursor < ranges.length && ranges[cursor][0] < start + link.length) return link;
        return `[[${raw.replace(target, () => replacement)}${suffix}]]`;
      });
  };
}
