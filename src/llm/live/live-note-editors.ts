export interface LiveNoteEditorCheck {
  workspace: string;
  path: string;
  expected: string | null;
  release: Array<(appended?: string) => void>;
}

// Each mounted dashboard checks every matching editor before the native
// compare-and-write. Keep those editors stable until its result is applied.
export async function appendWithEditorCheck(
  workspace: string, path: string, content: string, expected: string | null,
  write: (expected: string | null) => Promise<string>,
): Promise<string> {
  const check: LiveNoteEditorCheck = { workspace, path, expected, release: [] };
  let appended: string | undefined;
  try {
    const event = new CustomEvent("llm-hub:check-live-note", { detail: check, cancelable: true });
    if (!window.dispatchEvent(event)) throw new Error("Save the open note before appending from Live.");
    const saved = await write(check.expected);
    appended = content;
    return saved;
  } finally {
    for (const release of check.release) release(appended);
  }
}
