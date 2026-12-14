import ReactMarkdown, { type Components, defaultUrlTransform } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import {
  type ReactNode,
  type ImgHTMLAttributes,
  type MouseEvent,
  lazy,
  Suspense,
  useEffect,
  useId,
  useState,
} from "react";
import { useI18n } from "../i18n/context";
import { MermaidCodeBlock } from "./MermaidCodeBlock";
import { extendTurtlePrefixes } from "../lib/turtlePrefixes";
import { isLocalDocumentHref } from "../lib/wikiLinks";
import { workflowCodeBlockToMermaid } from "../workflow/codeBlock";

const TurtlePreview = lazy(() => import("./TurtlePreview"));

type MarkdownNode = {
  type?: string;
  lang?: string | null;
  position?: { start: { offset?: number } };
  value?: string;
  children?: MarkdownNode[];
  data?: {
    hProperties?: Record<string, string>;
  };
};

const calloutAliases: Record<string, string> = {
  summary: "abstract",
  tldr: "abstract",
  hint: "tip",
  important: "tip",
  check: "success",
  done: "success",
  help: "question",
  faq: "question",
  caution: "warning",
  attention: "warning",
  fail: "failure",
  missing: "failure",
  error: "danger",
  cite: "quote",
};

const supportedCallouts = new Set([
  "note",
  "abstract",
  "info",
  "todo",
  "tip",
  "success",
  "question",
  "warning",
  "failure",
  "danger",
  "bug",
  "example",
  "quote",
]);

const calloutIcons: Record<string, string> = {
  note: "i",
  abstract: "=",
  info: "i",
  todo: "✓",
  tip: "!",
  success: "✓",
  question: "?",
  warning: "!",
  failure: "x",
  danger: "!",
  bug: "*",
  example: "#",
  quote: '"',
};

function titleCase(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

function parseCalloutMarker(value: string) {
  const match = value.match(
    /^\[!([A-Za-z0-9_-]+)\]([+-])?(?:[ \t]+([^\n]*))?(?:\n([\s\S]*))?$/,
  );
  if (!match) return null;

  const rawType = match[1].toLowerCase();
  const normalizedType = calloutAliases[rawType] || rawType;
  const type = supportedCallouts.has(normalizedType) ? normalizedType : "note";

  return {
    type,
    title: match[3]?.trim() || titleCase(rawType),
    fold: match[2] === "+" ? "open" : match[2] === "-" ? "closed" : undefined,
    icon: calloutIcons[type] || calloutIcons.note,
    rest: match[4],
  };
}

function visitBlockquotes(node: MarkdownNode): void {
  if (node.type === "blockquote") {
    const first = node.children?.[0];
    const firstText = first?.type === "paragraph"
      ? first.children?.[0]
      : undefined;
    if (firstText?.type === "text" && typeof firstText.value === "string") {
      const callout = parseCalloutMarker(firstText.value);
      if (callout) {
        node.data = {
          ...node.data,
          hProperties: {
            ...node.data?.hProperties,
            "data-callout": callout.type,
            "data-callout-title": callout.title,
            "data-callout-icon": callout.icon,
            ...(callout.fold ? { "data-callout-fold": callout.fold } : {}),
          },
        };

        if (callout.rest) {
          firstText.value = callout.rest;
        } else if ((first?.children?.length || 0) <= 1) {
          node.children = node.children?.slice(1);
        } else {
          first?.children?.shift();
        }
      }
    }
  }

  node.children?.forEach(visitBlockquotes);
}

function remarkCallouts() {
  return (tree: MarkdownNode) => visitBlockquotes(tree);
}

function remarkTurtlePrefixes(byOffset: Map<number, ReadonlyMap<string, string>>) {
  return (tree: MarkdownNode) => {
    let prefixes: ReadonlyMap<string, string> = new Map();
    function visit(node: MarkdownNode) {
      const offset = node.position?.start.offset;
      if (node.type === "code" && /^(turtle|ttl)$/i.test(node.lang ?? "") && offset !== undefined) {
        byOffset.set(offset, prefixes);
        prefixes = extendTurtlePrefixes(prefixes, node.value ?? "");
      }
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}

function textFromChildren(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (Array.isArray(value)) return value.map(textFromChildren).join("");
  if (value && typeof value === "object" && "props" in value) {
    return textFromChildren(
      (value as { props?: { children?: unknown } }).props?.children,
    );
  }
  return "";
}

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(
    /\s+/g,
    "-",
  );
}

function MarkdownImage({
  src,
  resolveImageSrc,
  onImageClick,
  ...props
}: ImgHTMLAttributes<HTMLImageElement> & {
  resolveImageSrc?: (src: string) => Promise<string>;
  onImageClick?: (src: string) => void;
}) {
  const source = typeof src === "string" ? src : "";
  const local = !!resolveImageSrc && isLocalDocumentHref(source);
  const [resolved, setResolved] = useState<{ source: string; value: string }>(
    () => ({
      source,
      value: local ? "" : source,
    }),
  );
  const value = resolved.source === source
    ? resolved.value
    : local
    ? ""
    : source;

  useEffect(() => {
    let cancelled = false;
    if (!local || !resolveImageSrc) {
      setResolved({ source, value: source });
      return;
    }
    setResolved({ source, value: "" });
    void resolveImageSrc(source)
      .then((next) => {
        if (!cancelled) setResolved({ source, value: next || source });
      })
      .catch(() => {
        if (!cancelled) setResolved({ source, value: source });
      });
    return () => {
      cancelled = true;
    };
  }, [local, resolveImageSrc, source]);

  return (
    <img
      {...props}
      src={value || undefined}
      onClick={() => value && onImageClick?.(value)}
    />
  );
}

export function MarkdownPreview({
  content,
  isDark,
  onLinkClick,
  onLinkContextMenu,
  resolveImageSrc,
  onImageClick,
  onTaskChange,
  renderWikiEmbed,
  taskChangeOffset = 0,
  scrollTables = false,
}: {
  content: string;
  isDark: boolean;
  onLinkClick?: (href: string, event: MouseEvent<HTMLElement>) => void;
  onLinkContextMenu?: (href: string, event: MouseEvent<HTMLElement>) => void;
  resolveImageSrc?: (src: string) => Promise<string>;
  onImageClick?: (src: string) => void;
  onTaskChange?: (index: number, completed: boolean) => void;
  renderWikiEmbed?: (src: string) => ReactNode;
  taskChangeOffset?: number;
  scrollTables?: boolean;
}) {
  const { t } = useI18n();
  // Embeds and dashboard widgets may show the same note more than once.
  const footnotePrefix = `note-${useId()}-`;
  const turtlePrefixes = new Map<number, ReadonlyMap<string, string>>();
  let taskIndex = 0;
  return (
    <div className="markdown-preview">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCallouts, [remarkTurtlePrefixes, turtlePrefixes]]}
        remarkRehypeOptions={{ clobberPrefix: footnotePrefix, footnoteLabel: t("markdown.footnotes") }}
        rehypePlugins={[rehypeHighlight]}
        urlTransform={(url) =>
          isLocalDocumentHref(url) ? url : defaultUrlTransform(url)}
        components={{
          ...(scrollTables
            ? {
              table: ({ node: _node, ...props }) => (
                <div className="markdown-table-scroll">
                  <table {...props} />
                </div>
              ),
            } satisfies Components
            : {}),
          input: ({ type, checked, disabled, ...props }) => {
            const index = type === "checkbox" ? taskIndex++ : -1;
            return (
              <input
                {...props}
                type={type}
                checked={checked}
                disabled={type === "checkbox"
                  ? !onTaskChange || index < taskChangeOffset
                  : disabled}
                onChange={(event) => {
                  if (index >= taskChangeOffset) {
                    onTaskChange?.(
                      index - taskChangeOffset,
                      event.target.checked,
                    );
                  }
                }}
              />
            );
          },
          h1: ({ children }) => (
            <h1 id={slugify(textFromChildren(children))}>{children}</h1>
          ),
          h2: ({ id, children }) => id === "footnote-label" ? (
            <h2 id={footnotePrefix + "label"} hidden>{children}</h2>
          ) : (
            <h2 id={slugify(textFromChildren(children))}>{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 id={slugify(textFromChildren(children))}>{children}</h3>
          ),
          h4: ({ children }) => (
            <h4 id={slugify(textFromChildren(children))}>{children}</h4>
          ),
          h5: ({ children }) => (
            <h5 id={slugify(textFromChildren(children))}>{children}</h5>
          ),
          h6: ({ children }) => (
            <h6 id={slugify(textFromChildren(children))}>{children}</h6>
          ),
          p: ({ node, children }) => renderWikiEmbed && node?.children.some(child =>
            child.type === "element" && child.tagName === "img" && String(child.properties.src).startsWith("#wikiembed:"))
            ? <div className="wiki-embed-paragraph">{children}</div> : <p>{children}</p>,
          img: ({ src, alt, ...props }) => renderWikiEmbed && src?.startsWith("#wikiembed:")
            ? renderWikiEmbed(src) : (
            <MarkdownImage
              src={src}
              alt={alt}
              resolveImageSrc={resolveImageSrc}
              onImageClick={onImageClick}
              {...props}
            />
          ),
          li: ({ node: _node, id, children, ...props }) => {
            const prefix = footnotePrefix + "fn-";
            if (!id?.startsWith(prefix)) return <li {...props} id={id}>{children}</li>;
            const label = id.slice(prefix.length);
            return (
              <li {...props} id={id} tabIndex={-1} value={/^\d+$/.test(label) ? Number(label) : props.value}>
                {children}
              </li>
            );
          },
          a: ({ href, children, node: _node, ...props }) => {
            if (href?.startsWith("#" + footnotePrefix)) {
              const targetId = href.slice(1);
              const suffix = targetId.slice(footnotePrefix.length);
              const number = suffix.match(/^fn-(\d+)$/)?.[1];
              const back = suffix.match(/^fnref-(.+)$/)?.[1];
              return (
                <a
                  {...props}
                  href={href}
                  aria-describedby={back ? undefined : footnotePrefix + "label"}
                  aria-label={back ? t("markdown.back").replace("{id}", back) : props["aria-label"]}
                  onClick={(event) => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    const target = event.currentTarget.ownerDocument.getElementById(targetId);
                    if (!target) return;
                    event.preventDefault();
                    target.focus({ preventScroll: true });
                    target.scrollIntoView({ block: "center", inline: "nearest" });
                  }}
                >
                  {number ?? children}
                </a>
              );
            }
            if (href && onLinkClick && isLocalDocumentHref(href)) {
              return (
                <button
                  type="button"
                  className="markdown-link-button"
                  onClick={(event) => {
                    onLinkClick?.(href, event);
                  }}
                  onContextMenu={(event) => onLinkContextMenu?.(href, event)}
                >
                  {children}
                </button>
              );
            }
            return (
              <a
                href={href}
                target={href?.startsWith("#") ? undefined : "_blank"}
                rel="noreferrer"
                onClick={(event) => {
                  if (href) onLinkClick?.(href, event);
                }}
                onContextMenu={(event) => {
                  if (href) onLinkContextMenu?.(href, event);
                }}
                {...props}
              >
                {children}
              </a>
            );
          },
          blockquote({ children, ...props }) {
            const calloutType = String(
              (props as Record<string, unknown>)["data-callout"] || "",
            );
            if (!calloutType) {return (
                <blockquote {...props}>{children}</blockquote>
              );}

            const title = String(
              (props as Record<string, unknown>)["data-callout-title"] ||
                titleCase(calloutType),
            );
            const icon = String(
              (props as Record<string, unknown>)["data-callout-icon"] ||
                calloutIcons.note,
            );
            const isClosed = String(
              (props as Record<string, unknown>)["data-callout-fold"] || "",
            ) === "closed";

            return (
              <blockquote
                {...props}
                className={`callout callout-${calloutType}`}
              >
                <div className="callout-title">
                  <span className="callout-icon">{icon}</span>
                  <span>{title}</span>
                </div>
                {!isClosed && <div className="callout-body">{children}</div>}
              </blockquote>
            );
          },
          pre({ node, children, ...props }) {
            const code = node?.children[0];
            const classes = code?.type === "element" && code.tagName === "code" && code.properties.className;
            const fallback = <pre {...props}>{children}</pre>;
            if (Array.isArray(classes) && classes.some(name => /^language-(turtle|ttl)$/i.test(String(name)))) {
              return (
                <Suspense fallback={fallback}>
                  <TurtlePreview
                    source={textFromChildren(children).replace(/\n$/, "")}
                    prefixes={turtlePrefixes.get(node?.position?.start.offset ?? -1)}
                  />
                </Suspense>
              );
            }
            return fallback;
          },
          code({ className, children, node: _node, ...props }) {
            const isMermaid = /language-mermaid/.test(className || "");
            if (isMermaid) {
              return (
                <MermaidCodeBlock
                  code={String(children).replace(/\n$/, "")}
                  isDark={isDark}
                />
              );
            }
            if (
              /language-(?:hub-workflow|workflow)(?:\s|$)/.test(className || "")
            ) {
              const source = String(children).replace(/\n$/, "");
              try {
                return (
                  <MermaidCodeBlock
                    code={workflowCodeBlockToMermaid(source)}
                    isDark={isDark}
                  />
                );
              } catch (error) {
                return (
                  <pre className="code-block error-block"><code>{error instanceof Error ? error.message : String(error)}{"\n\n"}{source}</code></pre>
                );
              }
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
