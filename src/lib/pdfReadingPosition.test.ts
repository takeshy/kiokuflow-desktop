import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfReadingPosition } from "./pdfReadingPosition";

describe("PDF reading position", () => {
  const storage = new Map<string, string>();
  const open = (path = "/books/a.pdf", revision = "v1") => new PdfReadingPosition(path, revision);
  const position = { page: 4, offset: 0.37 };

  beforeEach(() => {
    storage.clear();
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps the last reading point per file across switches and rejects a replacement", () => {
    const first = open();
    first.record({ page: 3, offset: 0.7 });
    first.record(position);
    expect(storage.size).toBe(0);
    vi.advanceTimersByTime(250);
    const second = open("/other/a.pdf");
    expect(second.restore(10)).toBeUndefined();
    second.record({ page: 2, offset: 0 });
    second.flush();
    expect(open().restore(10)).toEqual(position);
    expect(open("/other/a.pdf").restore(10)).toEqual({ page: 2, offset: 0 });
    expect(open().restore(3)).toBeUndefined();
    expect(open("/books/a.pdf", "v2").restore(10)).toBeUndefined();
  });

  it("imports only the matching widget anchor and never reapplies it after replacement", () => {
    const legacy = { storageKey: "widget", key: "workspace:a.pdf:pdf:default" };
    storage.set(legacy.storageKey, JSON.stringify({
      key: legacy.key, top: 420, ratio: 0.25, targetPath: [0, 1],
      anchor: { kind: "pdf-page", ...position },
    }));
    expect(open().restore(10, { ...legacy, key: "workspace:b.pdf:pdf:default" })).toBeUndefined();
    expect(open().restore(3, legacy)).toBeUndefined();
    expect(open().restore(10, legacy)).toEqual(position);
    expect(open().restore(10)).toEqual(position);
    expect(open("/books/a.pdf", "v2").restore(10, legacy)).toBeUndefined();
  });

  it("ignores invalid data and tolerates blocked storage", () => {
    const reading = open();
    reading.record(position);
    reading.flush();
    const key = [...storage.keys()][0];
    for (const raw of ["{", "null", '{"fingerprint":"v1","page":1.1,"offset":0}',
      '{"fingerprint":"v1","page":1,"offset":2}']) {
      storage.set(key, raw);
      expect(reading.restore(10)).toBeUndefined();
    }
    vi.stubGlobal("localStorage", undefined);
    expect(reading.restore(10)).toBeUndefined();
    reading.record(position);
    expect(reading.flush).not.toThrow();
  });
});
