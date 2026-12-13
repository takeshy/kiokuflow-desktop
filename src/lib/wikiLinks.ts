import { codeRanges } from "./wikiCode";
import { isWindowsPath } from "./memoPath";

export const IMAGE_EXT_RE = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i;

export function transformWikiLinks(body: string): string {
  if (!body.includes("[[")) return body;
  const ranges = codeRanges(body);
  let cursor = 0;
  return body.replace(/(!?)\[\[([^\]\r\n]+)\]\]/g, (match, embed: string, target: string, at: number) => {
    while (cursor < ranges.length && ranges[cursor][1] <= at) cursor++;
    if (body[at - 1] === "\\" || (cursor < ranges.length && ranges[cursor][0] < at + match.length)) return match;
    const encoded = encodeURIComponent(target).replace(/\(/g, "%28").replace(/\)/g, "%29");
    if (embed) return `![${target}](#wikiembed:${encoded})`;
    const label = target.split("|")[1]?.trim() || target.split("|")[0].trim();
    return `[${label}](#wiki:${encoded})`;
  });
}

export function wikiTargetToPath(baseDirPath: string, target: string): string {
  const clean = target.split("|")[0].split("#")[0].trim();
  return localTargetToPath(baseDirPath, clean);
}

export function wikiEmbedPathCandidates(
  baseDirPath: string,
  src: string,
): string[] {
  const marker = /^#wiki(?:embed)?:/.exec(src)?.[0] ?? "";
  const target = marker
    ? safeDecodeURIComponent(src.slice(marker.length))
    : src;
  return [
    wikiTargetToPath("", target),
    wikiTargetToPath(baseDirPath, target),
  ].filter((path, index, paths) => path && paths.indexOf(path) === index);
}

export function localTargetToPath(baseDirPath: string, target: string): string {
  const clean = target.split("#")[0].trim();
  if (!clean) return "";
  const windows = isWindowsPath(baseDirPath) || isWindowsPath(clean);
  if (
    clean.startsWith("/") || isWindowsPath(clean) || clean.startsWith("\\\\")
  ) {
    return /\.[A-Za-z0-9]+$/.test(clean) ? clean : `${clean}.md`;
  }
  const withExt = /\.[A-Za-z0-9]+$/.test(clean) ? clean : `${clean}.md`;
  const separator = windows ? "\\" : "/";
  if (!baseDirPath) return withExt;
  const trimmed = baseDirPath.endsWith("/") || baseDirPath.endsWith("\\")
    ? baseDirPath.slice(0, -1)
    : baseDirPath;
  return `${trimmed}${separator}${withExt}`;
}

export function localHrefToPathCandidates(
  baseDirPath: string,
  href: string,
): string[] {
  const target = hrefToLocalTarget(href);
  const clean = target.split("#")[0].trim();
  if (!clean) return [];
  if (
    clean.startsWith("/") && !isWindowsPath(clean) && !clean.startsWith("\\\\")
  ) {
    const rootTarget = clean.replace(/^\/+/, "");
    const ancestorTargets: string[] = [];
    if (/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(baseDirPath)) {
      let ancestor = baseDirPath.replace(/[\\/]+$/, "");
      while (ancestor) {
        ancestorTargets.push(localTargetToPath(ancestor, rootTarget));
        const parent = pathDirName(ancestor);
        if (!parent || parent === ancestor) break;
        ancestor = parent;
      }
    }
    return [
      localTargetToPath("", rootTarget),
      localTargetToPath(baseDirPath, rootTarget),
      ...ancestorTargets,
    ]
      .filter((path, index, paths) => path && paths.indexOf(path) === index);
  }
  return [localTargetToPath(baseDirPath, clean)];
}

export function isLocalDocumentHref(href: string): boolean {
  if (!href) return false;
  const decoded = safeDecodeURIComponent(href);
  if (isWindowsPath(decoded) || /^file:\/\//i.test(decoded)) return true;
  if (href.startsWith("#wiki:") || href.startsWith("#wikiembed:")) return true;
  if (href.startsWith("#")) return false;
  if (href.startsWith("//")) return false;
  if (/^https?:\/\/wails\.localhost(?::\d+)?\//i.test(href)) return true;
  return !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(href);
}

export function hrefToLocalTarget(href: string): string {
  if (/^file:\/\//i.test(href)) {
    try {
      const pathname = decodeURIComponent(new URL(href).pathname);
      return /^\/[A-Za-z]:\//.test(pathname) ? pathname.slice(1) : pathname;
    } catch {
      return safeDecodeURIComponent(href.replace(/^file:\/+/i, ""));
    }
  }
  if (/^https?:\/\/wails\.localhost(?::\d+)?\//i.test(href)) {
    try {
      return decodeURIComponent(new URL(href).pathname);
    } catch {
      return href;
    }
  }
  return safeDecodeURIComponent(href);
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function pathDirName(path: string): string {
  const separatorIndex = Math.max(
    path.lastIndexOf("/"),
    path.lastIndexOf("\\"),
  );
  return separatorIndex === -1 ? "" : path.slice(0, separatorIndex);
}

export interface WikiFile { id: string; name: string; path: string }

function wikiKey(value: string): string {
  return value.trim().replace(/\.md$/i, "").toLowerCase();
}

// Keep duplicate names distinguishable from missing notes. In particular, an
// ambiguous Timeline link must never trigger "create missing note".
type WikiIndex = Map<string, WikiFile | null>;
const indexes = new WeakMap<WikiFile[], WikiIndex>();

function wikiIndex(files: WikiFile[]): WikiIndex {
  const cached = indexes.get(files);
  if (cached) return cached;
  const index: WikiIndex = new Map();
  for (const file of files) {
    const path = wikiKey(file.path || file.name);
    const name = wikiKey(file.name);
    for (const key of [name, path.includes("/") ? path : "./" + path]) {
      index.set(key, index.has(key) ? null : file);
    }
  }
  indexes.set(files, index);
  return index;
}

export function resolveWikiTarget(files: WikiFile[], target: string): WikiFile | null | undefined {
  const key = wikiKey(target.split("#")[0]);
  return key ? wikiIndex(files).get(key) : undefined;
}

export function wikiTargetForFile(files: WikiFile[], file: WikiFile, keepExtension = false): string {
  let target = file.name;
  if (resolveWikiTarget(files, file.name)?.id !== file.id) {
    target = file.path.includes("/") ? file.path : "./" + file.name;
  }
  return keepExtension ? target : target.replace(/\.md$/i, "");
}

export function wikiEmbeds(files: WikiFile[], paths: string[]): string {
  const byId = new Map(files.map(file => [file.id, file]));
  return paths.flatMap(path => {
    const file = byId.get(path);
    if (!file || /[[\]#|\r\n]/.test(path)) return [];
    const target = wikiTargetForFile(files, file);
    return resolveWikiTarget(files, target)?.id === file.id ? [`![[${target}]]`] : [];
  }).join("\n");
}

export function wikiSpec(src: string) {
  return safeDecodeURIComponent(src.replace(/^#wiki(?:embed)?:/, ""));
}
