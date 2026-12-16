import { parseFileViewPosition } from "./fileViewPosition";

export interface PdfPosition {
  page: number;
  offset: number;
}

/** Keep the reading point local. Saving it must never rewrite the PDF or
 * make it a pending edit. Different views of the same file share one key. */
export class PdfReadingPosition {
  private readonly key: string;
  private pending?: PdfPosition;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(fileKey: string, private fingerprint: string) {
    this.key = "kiokuflow:pdf-position:" + fileKey;
  }

  restore(pageCount: number, legacy?: { storageKey: string; key: string }): PdfPosition | undefined {
    try {
      const raw = localStorage.getItem(this.key);
      // Older versions kept only the last file viewed in each widget.
      if (raw === null && legacy) {
        const anchor = parseFileViewPosition(localStorage.getItem(legacy.storageKey), legacy.key)?.anchor;
        if (anchor?.kind !== "pdf-page" || anchor.page > pageCount) return;
        const position = { page: anchor.page, offset: anchor.offset };
        this.record(position);
        this.flush();
        return position;
      }
      const saved = JSON.parse(raw ?? "null");
      if (saved?.fingerprint !== this.fingerprint) return;
      const { page, offset } = saved;
      if (!Number.isInteger(page) || page < 1 || page > pageCount) return;
      if (!Number.isFinite(offset) || offset < 0 || offset > 1) return;
      return { page, offset };
    } catch { /* Storage can be disabled or contain an incomplete entry. */ }
  }

  record(position: PdfPosition) {
    this.pending = position;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.flush, 250);
  }

  flush = () => {
    clearTimeout(this.timer);
    if (!this.pending) return;
    try {
      localStorage.setItem(this.key, JSON.stringify({ ...this.pending, fingerprint: this.fingerprint }));
    } catch { /* Storage quotas should not affect reading. */ }
    this.pending = undefined;
  };
}
