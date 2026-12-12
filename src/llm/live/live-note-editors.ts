export interface LiveNoteEditorCheck {
  workspace: string;
  path: string;
  expected: string | null;
  release: Array<(updatedContent?: string) => void>;
}

// Each mounted dashboard checks every matching editor before the native
// compare-and-write. Keep those editors stable until its result is applied.
export async function writeWithEditorCheck(
  workspace: string, path: string, content: string, expected: string | null,
  write: (expected: string | null) => Promise<string>,
): Promise<string> {
  const check: LiveNoteEditorCheck = { workspace, path, expected, release: [] };
  let updatedContent: string | undefined;
  try {
    const event = new CustomEvent("llm-hub:check-live-note", { detail: check, cancelable: true });
    if (!window.dispatchEvent(event)) throw new Error("Save the open note before editing from Live.");
    const saved = await write(check.expected);
    updatedContent = content;
    return saved;
  } finally {
    for (const release of check.release) release(updatedContent);
  }
}
