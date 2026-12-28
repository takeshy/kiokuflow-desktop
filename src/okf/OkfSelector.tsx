import { useEffect, useRef, useState } from "react";
import { BookOpen, Diamond, FilePlus2, FlaskConical, Network, Plus, X } from "lucide-react";
import { useI18n } from "../i18n/context";
import { discoverOntologies, type OntologyFile } from "../ontology/ontology-files";
import type { OntologyChat } from "../ontology/OntologyContext";
import type { OkfBundle } from "./okf";

function name(file: OntologyFile) {
  return file.title || file.path.split("/").pop()?.replace(/\.(md|jsonld|json)$/i, "");
}

export function OkfSelector({ bundles, activeIds, disabled, onToggle, onRefresh, chat }: {
  bundles: OkfBundle[];
  activeIds: string[];
  disabled?: boolean;
  onToggle: (id: string) => void;
  onRefresh: () => void;
  chat: OntologyChat;
}) {
  const { t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<"all" | "okf" | "files" | "pick">("all");
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<Awaited<ReturnType<typeof discoverOntologies>>>();
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { base, secretFolder } = chat.workspace;
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setChoices(undefined);
    setFailed(false);
    void discoverOntologies({ base, secretFolder }).then(value => {
      if (!cancelled) setChoices(value);
    }).catch(() => { if (!cancelled) setFailed(true); });
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open, base, secretFolder]);

  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  const filtered = group === "files" || group === "pick" ? [] : bundles.filter(b => matches(b.name + " " + b.id));
  const files = group === "okf" ? [] : (group === "pick" ? choices?.all : choices?.suggested)
    ?.filter(f => matches(f.path + " " + (f.title ?? ""))) ?? [];
  const sample = async () => {
    setOpen(false);
    const source = language === "ja" ? await import("../../docs/examples/member-discount-ja.md?raw")
      : await import("../../docs/examples/member-discount.md?raw");
    chat.create(source.default, "Ontologies/member-discount.md");
  };

  return <div className="chat-okf-selector" ref={ref}>
    <BookOpen size={14} aria-hidden="true" />
    {bundles.filter(b => activeIds.includes(b.id)).map(bundle => (
      <span key={bundle.id} title={bundle.id || "(root)"}>
        {bundle.hasOntology && <Network size={12} />}
        <strong>{bundle.name}</strong>
        <button type="button" aria-label={t("ontology.remove")} disabled={disabled} onClick={() => onToggle(bundle.id)}><X size={12} /></button>
      </span>
    ))}
    {chat.files.map(file => (
      <span key={file.path} className="ontology-file" title={file.path}>
        <Diamond size={12} />
        <button type="button" title={t("ontology.test")} onClick={() => void chat.inspect(file)}><strong>{name(file)}</strong></button>
        <button type="button" aria-label={t("ontology.remove")} disabled={disabled} onClick={() => chat.remove(file)}><X size={12} /></button>
      </span>
    ))}
    <button type="button" className="add" disabled={disabled} aria-expanded={open}
      title={t("ontology.knowledge")} aria-label={t("ontology.knowledge")}
      onClick={() => {
        if (!open) { setQuery(""); setGroup("all"); onRefresh(); }
        setOpen(!open);
      }}>
      <Plus size={12} />
    </button>
    {chat.error && <div role="alert" className="ontology-issue">{chat.error}</div>}
    {open && <div className="chat-okf-menu">
      <header>
        {(["all", "okf", "files"] as const).map(tab => (
          <button key={tab} type="button" aria-pressed={tab === group} onClick={() => { setQuery(""); setGroup(tab); }}>
            {tab === "okf" ? "OKF" : t(`ontology.${tab}`)}
          </button>
        ))}
        <button type="button" aria-label={t("common.close")} onClick={() => setOpen(false)}><X size={14} /></button>
      </header>
      <input type="search" autoFocus value={query} aria-label={t("ontology.search")} placeholder={t("ontology.search")} onChange={e => setQuery(e.target.value)} />
      <div className="knowledge-list">
        {filtered.map(bundle => <label key={bundle.id} title={bundle.id}>
          <input type="checkbox" checked={activeIds.includes(bundle.id)} disabled={disabled} onChange={() => onToggle(bundle.id)} />
          <span><strong>{bundle.name}</strong><small>{bundle.builtin ? "built-in" : bundle.id || "(root)"}</small></span>
          {bundle.hasOntology && <Network size={14} />}<small>OKF</small>
        </label>)}
        {files.map(file => {
          const selected = chat.files.some(f => f.path === file.path);
          return <div key={file.path}>
            <label title={file.path}>
              <input type="checkbox" checked={selected} disabled={disabled} onChange={() => selected ? chat.remove(file) : void chat.inspect(file, "use")} />
              <span><strong>{name(file)}</strong><small>{file.path}</small></span>
            </label>
            <button type="button" title={t("ontology.test")} aria-label={t("ontology.test")}
              onClick={() => { setOpen(false); void chat.inspect(file); }}><FlaskConical size={15} /></button>
          </div>;
        })}
        {failed && group !== "okf" ? <small role="alert">{t("ontology.error")}</small>
          : !filtered.length && !files.length && <small>{t(!choices && group !== "okf" ? "ontology.busy" : "ontology.noFiles")}</small>}
      </div>
      <button type="button" aria-pressed={group === "pick"} onClick={() => { setGroup("pick"); setQuery(""); }}><BookOpen size={14}/>{t("ontology.pick")}</button>
      <button type="button" onClick={() => { setOpen(false); chat.create(); }}><FilePlus2 size={14}/>{t("ontology.create")}</button>
      <button type="button" onClick={() => void sample()}><FlaskConical size={14}/>{t("ontology.sample")}</button>
      {chat.active && <>
        <button type="button" onClick={() => { setOpen(false); void chat.inspect(chat.active!); }}>{t("ontology.current")}</button>
        <button type="button" onClick={() => { setOpen(false); void chat.inspect(chat.active!, "generate"); }}>{t("ontology.generate")}</button>
      </>}
    </div>}
  </div>;
}
