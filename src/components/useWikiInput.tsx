import { useEffect, useState, type KeyboardEvent, type RefObject } from "react";
import { listWikiFiles } from "../lib/wikiTree";
import { resolveWikiTarget, wikiTargetForFile, type WikiFile } from "../lib/wikiLinks";
import type { FileScope } from "../lib/fileRef";

export function wikiQuery(text: string, end: number) {
  return /\[\[([^\[\]#|\r\n]*)$/.exec(text.slice(0, end))?.[1];
}

export function useWikiInput(ref: RefObject<HTMLTextAreaElement | null>, scope: FileScope | undefined,
  onChange: (value: string) => void) {
  const [query, setQuery] = useState<string>();
  const [files, setFiles] = useState<WikiFile[]>([]);
  const [index, setIndex] = useState(0);
  const active = query !== undefined;
  const close = () => setQuery(undefined);
  useEffect(() => {
    if (!scope || !active) { setFiles([]); return; }
    let cancelled = false;
    void listWikiFiles(scope).then(list => { if (!cancelled) setFiles(list); }).catch(close);
    return () => { cancelled = true; };
  }, [scope, active]);

  useEffect(() => {
    const editor = ref.current;
    if (!scope || !editor) return;
    const drop = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      editor.setRangeText(text, editor.selectionStart, editor.selectionEnd, "end");
      onChange(editor.value);
      close();
      editor.focus();
    };
    editor.addEventListener("kiokuflow:wiki-drop", drop);
    return () => editor.removeEventListener("kiokuflow:wiki-drop", drop);
  }, [ref, scope, onChange]);

  const options = !active ? [] : files.filter(file =>
    !/[[\]#|\r\n]/.test(file.path) && file.path.toLowerCase().includes(query.toLowerCase()) &&
    resolveWikiTarget(files, wikiTargetForFile(files, file))?.id === file.id).slice(0, 10);
  useEffect(() => {
    if (active) ref.current?.parentElement?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block: "nearest"});
  }, [index, active, ref]);
  const inspect = (editor: HTMLTextAreaElement) => {
    if (!scope) return;
    setQuery(wikiQuery(editor.value, editor.selectionStart));
    setIndex(0);
  };
  const pick = (file: WikiFile) => {
    const editor = ref.current;
    close();
    if (!editor || query === undefined || wikiQuery(editor.value, editor.selectionStart) !== query) return;
    const end = editor.selectionStart;
    editor.setRangeText(wikiTargetForFile(files, file) + "]]", end - query.length,
      end + (editor.value.startsWith("]]", end) ? 2 : 0), "end");
    onChange(editor.value);
    editor.focus();
  };
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!options.length || event.nativeEvent.isComposing) return false;
    if (event.key === "Escape") close();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      setIndex((index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (event.key === "Enter" || event.key === "Tab") pick(options[index] ?? options[0]);
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  const menu = options.length > 0 && <div className="wiki-options">
    {options.map((file, i) => <button type="button" key={file.id} aria-pressed={i === index}
      onMouseDown={event => event.preventDefault()} onClick={() => pick(file)}>{file.path}</button>)}
  </div>;
  return { inspect, close, keyDown, menu };
}
