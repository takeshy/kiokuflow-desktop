import { ArrowRight, Code2, Minus, Network, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useI18n } from "../i18n/context";
import { buildTurtleDiagram, type Namespace } from "../lib/turtleDiagram";

function Namespaces({ items }: { items: Namespace[] }) {
  return (
    <dl className="turtle-namespaces">
      {items.map(({ prefix, iri }, index) => (
        <div key={index}>
          <dt>{prefix}</dt>
          <dd><ArrowRight aria-hidden size={16} /><span>{iri}</span></dd>
        </div>
      ))}
    </dl>
  );
}

export default function TurtlePreview({ source, prefixes }: {
  source: string;
  prefixes?: ReadonlyMap<string, string>;
}) {
  const { t } = useI18n();
  const marker = useId();
  const [showSource, setShowSource] = useState(false);
  const [zoom, setZoom] = useState(1);
  const diagram = useMemo(() => {
    try {
      return buildTurtleDiagram(source, prefixes);
    } catch (error) {
      return { kind: "error", message: error instanceof Error ? error.message : "" } as const;
    }
  }, [source, prefixes]);

  const code = <pre><code className="language-turtle">{source}</code></pre>;
  if (diagram.kind === "large" || diagram.kind === "error") {
    return (
      <div>
        <p className="turtle-warning">
          {diagram.kind === "large" ? t("markdown.large") : t("markdown.invalid") + " " + diagram.message}
        </p>
        {code}
      </div>
    );
  }
  if (diagram.kind === "namespaces" && !diagram.namespaces.length) return code;

  const title = diagram.kind === "graph" ? t("markdown.graph") : t("markdown.namespaces");
  return (
    <figure className="turtle-preview">
      <figcaption>
        <Network size={16} />
        <strong>{title}</strong>
        {diagram.kind === "graph" && !showSource && <>
          <button type="button" aria-label={t("canvas.zoomOut")} disabled={zoom <= 0.25} onClick={() => setZoom(zoom - 0.25)}>
            <Minus size={14} />
          </button>
          <button type="button" aria-label={t("markdown.resetZoom")} onClick={() => setZoom(1)}>{zoom * 100}%</button>
          <button type="button" aria-label={t("canvas.zoomIn")} disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}>
            <Plus size={14} />
          </button>
        </>}
        <button type="button" onClick={() => setShowSource(!showSource)}>
          {showSource
            ? <><Network size={14} />{t("markdown.diagram")}</>
            : <><Code2 size={14} />{t("markdown.source")}</>}
        </button>
      </figcaption>
      {showSource ? code : diagram.kind === "namespaces" ? <Namespaces items={diagram.namespaces} /> : <>
        <div className="turtle-graph">
          <svg role="img" aria-label={title} width={diagram.width * zoom} height={diagram.height * zoom}
            viewBox={`0 0 ${diagram.width} ${diagram.height}`} fontSize={12} textAnchor="middle">
            <defs>
              <marker id={marker} orient="auto" markerWidth="7" markerHeight="7" refX="7" refY="3.5">
                <path d="M0 0 L7 3.5 L0 7Z" fill="var(--muted)" />
              </marker>
            </defs>
            {diagram.edges.map((edge, i) => (
              <polyline key={i} fill="none" stroke="var(--muted)" strokeWidth={1.5}
                markerEnd={`url(#${marker})`} points={edge.points.map(p => `${p.x},${p.y}`).join(" ")} />
            ))}
            {diagram.edges.map((edge, i) => (
              <text key={i} x={edge.x} y={edge.y + 4} fill="currentColor"><title>{edge.title}</title>{edge.label}</text>
            ))}
            {diagram.nodes.map((node, i) => (
              <g key={i} transform={`translate(${node.x} ${node.y})`}>
                <title>{node.title}</title>
                <rect x={-node.width / 2} y={-node.height / 2} width={node.width} height={node.height}
                  rx={node.literal ? 5 : 19} fill={node.literal ? "var(--panel-subtle)" : "var(--accent-soft)"}
                  stroke={node.literal ? "var(--muted)" : "var(--accent)"} />
                <text y={4} fill="currentColor">{node.label}</text>
              </g>
            ))}
          </svg>
        </div>
        {diagram.namespaces.length > 0 && (
          <details>
            <summary>{t("markdown.namespaces")} ({diagram.namespaces.length})</summary>
            <Namespaces items={diagram.namespaces} />
          </details>
        )}
      </>}
    </figure>
  );
}
