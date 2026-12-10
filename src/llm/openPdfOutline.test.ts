import { test, expect } from "vitest";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openWorkspacePdf, pdfOutline, registerWorkspacePdf } from "./openPdfOutline";

test("section lookup returns named and nested PDF bookmarks at their physical page numbers", async () => {
  const doc = {
    numPages: 30,
    getOutline: async () => [
      { title: "Introduction", dest: "intro", items: [
        { title: "Background", dest: [23], items: [] },
      ] },
      { title: "Methods", dest: [{ num: 90 }], items: [] },
    ],
    getDestination: async (name: string) => name === "intro" ? [22] : null,
    getPageIndex: async (ref: { num: number }) => ref.num === 90 ? 25 : -1,
  } as unknown as PDFDocumentProxy;
  const path = "papers/paper.pdf";
  const release = registerWorkspacePdf(path, doc);
  expect(openWorkspacePdf(path)).toBe(doc);
  expect(await pdfOutline(doc)).toEqual({
    totalPages: 30, outline: [
      { title: "Introduction", depth: 0, page: 23 },
      { title: "Background", depth: 1, page: 24 },
      { title: "Methods", depth: 0, page: 26 },
    ],
  });
  release();
  expect(openWorkspacePdf(path)).toBeUndefined();
});

test("large outlines can be read to the end without skipping or repeating bookmarks", async () => {
  const items = Array.from({ length: 400 }, (_, i) => ({
    title: i === 0 ? "長".repeat(5000) : `節 ${i}`,
    dest: [i], items: [],
  }));
  const doc = { numPages: items.length, getOutline: async () => items } as unknown as PDFDocumentProxy;
  let start = 1;
  const pages = [];
  do {
    const result = await pdfOutline(doc, start);
    if (!("outline" in result) || !result.outline) throw Error("missing outline");
    expect(new TextEncoder().encode(JSON.stringify(result)).length).toBeLessThanOrEqual(8192);
    if (start === 1) expect(result.outline[0].titleTruncated).toBe(true);
    pages.push(...result.outline.map(entry => entry.page));
    if (!("nextBookmark" in result) || !result.nextBookmark) break;
    expect(result.nextBookmark).toBe(start + result.outline.length);
    start = result.nextBookmark;
  } while (start <= items.length);
  expect(pages).toEqual(items.map((_, i) => i + 1));
  expect(await pdfOutline(doc, -1)).toHaveProperty("error");
});
