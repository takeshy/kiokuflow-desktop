import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { MarkdownPreview } from "./MarkdownPreview";
import { parseFrontmatter } from "./FrontmatterEditor";
import type { PdfViewerHandle } from "./PdfViewer";
import { useI18n } from "../i18n/context";
import { fileRef, readFileRef, type FileScope } from "../lib/fileRef";
import { isEncryptedFile } from "../lib/hybridEncryption";
import { localHrefToPathCandidates, pathDirName, transformWikiLinks, wikiSpec } from "../lib/wikiLinks";
import { extractMarkdownSubpath, parseEmbedSpec } from "../lib/wikiSubpath";
import { wikiCandidates } from "../lib/wikiTree";
import { parseCanvas } from "../canvas/model";

function CanvasPreview({ content, name }: { content: string; name: string }) {
  const { nodes, edges } = parseCanvas(content).data;
  if (!nodes.length) return <span>{name}</span>;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const left = Math.min(...nodes.map(n => n.x)) - 16;
  const top = Math.min(...nodes.map(n => n.y)) - 16;
  const width = Math.max(...nodes.map(n => n.x + n.width)) - left + 16;
  const height = Math.max(...nodes.map(n => n.y + n.height)) - top + 16;
  return (
    <svg viewBox={`${left} ${top} ${width} ${height}`} className="wiki-canvas" role="img" aria-label={name}>
      {edges.map(edge => {
        const a = byId.get(edge.fromNode), b = byId.get(edge.toNode);
        return a && b && <line key={edge.id} stroke="#64748b" strokeWidth={3}
          x1={a.x + a.width / 2} y1={a.y + a.height / 2} x2={b.x + b.width / 2} y2={b.y + b.height / 2} />;
      })}
      {nodes.map(node => (
        <g key={node.id}>
          <rect x={node.x} y={node.y} width={node.width} height={node.height} rx={6} stroke="#64748b" fill={node.type === "group" ? "none" : "#f8fafc"} />
          <text x={node.x + 8} y={node.y + 24} fill="#334155">
            {(node.label || node.text || node.file || node.url || "").slice(0, Math.max(0, Math.floor(node.width / 16) - 1))}
          </text>
        </g>
      ))}
    </svg>
  );
}

const PDF = lazy(() => import("./PdfViewer").then(m => ({default: m.PdfViewer})));

interface Props {
  body: string;
  path: string;
  scope: FileScope;
  isDark: boolean;
  onLinkClick: (href: string, event: MouseEvent<HTMLElement>, path: string) => void;
  onLinkContextMenu?: (href: string, event: MouseEvent<HTMLElement>, path: string) => void;
  onImageClick?: (src: string) => void;
  trail?: string[];
}

export function WikiMarkdown(props: Props) {
  const { body, path, scope, isDark, onLinkClick, onLinkContextMenu, onImageClick } = props;
  const content = useMemo(() => transformWikiLinks(body), [body]);
  const image = useCallback(async (src: string) => {
    for (const candidate of localHrefToPathCandidates(pathDirName(path), src)) {
      try {
        const absolute = /^(?:[a-z]:[\\/]|\/|\\\\)/i.test(candidate);
        const result = await readFileRef(fileRef(absolute ? "absolute" : scope, candidate));
        if (result?.content.startsWith("data:")) return result.content;
      } catch { /* Try the next source-relative candidate. */ }
    }
    return src;
  }, [scope, path]);

  return <MarkdownPreview content={content} isDark={isDark}
    onLinkClick={(href, event) => onLinkClick(href, event, path)}
    onLinkContextMenu={onLinkContextMenu && ((href, event) => onLinkContextMenu(href, event, path))}
    resolveImageSrc={image} onImageClick={onImageClick}
    renderWikiEmbed={src => <WikiEmbed key={src} {...props} src={src} />} />;
}

export function WikiEmbed({src, snippet = false, ...props}: Omit<Props, "body"> & {src: string; snippet?: boolean}) {
  const { path, scope, isDark, trail = [], onImageClick, onLinkClick } = props;
  const { t } = useI18n();
  const {target, subpath, page, width, height} = parseEmbedSpec(wikiSpec(src));
  const pdf = useRef<PdfViewerHandle>(null);
  const [entry, setEntry] = useState<{path: string; content: string} | "missing" | "ambiguous" | "limit">();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const update = () => setVersion(n => n + 1);
    const events = ["kiokuflow:wiki-changed", "llm-hub:workspace-changed", "llm-hub:file-content-changed"];
    for (const event of events) window.addEventListener(event, update);
    return () => { for (const event of events) window.removeEventListener(event, update); };
  }, []);
  const ancestors = JSON.stringify(trail);
  useEffect(() => {
    let cancelled = false;
    setEntry(undefined);
    const load = async () => {
      const paths = await wikiCandidates(scope, pathDirName(path), src);
      if (!paths.length) return "ambiguous" as const;
      for (const candidate of paths) {
        if (snippet && !/\.(md|markdown)$/i.test(candidate)) return "limit" as const;
        if (/\.(?:md|markdown|canvas)$/i.test(candidate) &&
          (trail.length >= 3 || trail.includes(candidate) || candidate === path)) return "limit" as const;
        if (!/\.(?:md|markdown|canvas|pdf|avif|bmp|gif|jpe?g|png|svg|webp|mp3|m4a|aac|wav|ogg|flac|mp4|mov|webm)$/i.test(candidate)) continue;
        try {
          const result = await readFileRef(fileRef(scope, candidate));
          if (result && !isEncryptedFile(result.content)) return { path: candidate, content: result.content };
        } catch { /* Missing or unreadable relative path. */ }
      }
      return "missing" as const;
    };
    void load().then(result => { if (!cancelled) setEntry(result); })
      .catch(() => { if (!cancelled) setEntry("missing"); });
    return () => { cancelled = true; };
  }, [scope, path, src, ancestors, version, snippet]);

  if (!entry) return <span>…</span>;
  if (entry === "ambiguous") return <em>{t("wiki.ambiguous")}</em>;
  if (entry === "missing") return <em>{t("wiki.missing")}</em>;
  const open = (event: MouseEvent<HTMLElement>) => onLinkClick(src.replace("#wikiembed:", "#wiki:"), event, path);
  const label = <button type="button" className="markdown-link-button" onClick={open}>{target}</button>;
  if (entry === "limit") return snippet ? <span>{target}</span> : label;
  const name = entry.path;
  const content = entry.content;
  if (/\.(?:md|markdown)$/i.test(name)) {
    const body = extractMarkdownSubpath(parseFrontmatter(content).body, subpath);
    if (snippet) return <span style={{ whiteSpace: "pre-wrap" }}>{body.trim().slice(0, 280) || t("wiki.missing")}</span>;
    return <div className="timeline-note-embed" style={{width, maxWidth: "100%", maxHeight: height, overflow: "auto"}}>
      {label}
      {subpath && !body ? <em>{t("wiki.missing")}</em> :
        <WikiMarkdown {...props} path={name} body={body} trail={[...trail, name]} />}
    </div>;
  }
  if (/\.canvas$/i.test(name)) {
    return <button type="button" className="wiki-canvas-button" style={{width, height}} onClick={open}>
      <CanvasPreview name={name} content={content} />
    </button>;
  }
  if (/\.pdf$/i.test(name)) {
    return <div className="wiki-document" style={{width, height: height || 400}}>
      <Suspense fallback={label}>
        <PDF ref={pdf} content={content} title={target} scalePercent={100}
          readingFile={page ? undefined : fileRef(scope, name)}
          onPagesReady={() => { if (page) void pdf.current?.scrollToPage(page); }} />
      </Suspense>
    </div>;
  }
  if (!content.startsWith("data:")) return label;
  if (/\.(mp4|mov|webm)$/i.test(name)) return <video controls preload="metadata" src={content} width={width} height={height} />;
  if (/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(name)) return <audio controls preload="metadata" src={content} />;
  return <img src={content} alt={target} width={width} height={height}
    onClick={onImageClick ? () => onImageClick(content) : open} />;
}
