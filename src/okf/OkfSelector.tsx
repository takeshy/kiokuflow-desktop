import { useEffect, useRef, useState } from "react";
import { BookOpen, Plus, X } from "lucide-react";
import type { OkfBundle } from "./okf";

export function OkfSelector({ bundles, activeIds, disabled, onToggle, onRefresh }: {
  bundles: OkfBundle[];
  activeIds: string[];
  disabled?: boolean;
  onToggle: (id: string) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  if (!bundles.length) return null;
  return (
    <div className="chat-okf-selector" ref={ref}>
      <BookOpen size={14} />
      {bundles.filter((bundle) => activeIds.includes(bundle.id)).map((bundle) => (
        <span key={bundle.id} title={bundle.id || "(root)"}>
          {bundle.name}
          <button type="button" disabled={disabled} onClick={() => onToggle(bundle.id)}><X size={10} /></button>
        </span>
      ))}
      <button type="button" className="add" disabled={disabled} title="OKF knowledge bundles" onClick={() => {
        if (!open) { setQuery(""); onRefresh(); }
        setOpen((value) => !value);
      }}><Plus size={12} /></button>
      {open && <div className="chat-okf-menu">
        <header><strong>OKF knowledge bundles</strong><button type="button" aria-label="Close" onClick={() => setOpen(false)}><X size={12} /></button></header>
        <input type="search" autoFocus value={query} aria-label="Filter knowledge bundles" placeholder="Filter knowledge bundles" onChange={event => setQuery(event.target.value)} />
        {bundles.filter(bundle => (bundle.name + " " + bundle.id).toLowerCase().includes(query.trim().toLowerCase())).map((bundle) => <label key={bundle.id}>
          <input type="checkbox" checked={activeIds.includes(bundle.id)} disabled={disabled} onChange={() => onToggle(bundle.id)} />
          <span><strong>{bundle.name}</strong><small>{bundle.builtin ? "built-in" : bundle.id || "(root)"}</small></span>
        </label>)}
      </div>}
    </div>
  );
}
