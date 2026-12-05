import { expect, test } from "vitest";
import { memoSourceCandidates } from "./memoSource";

test("legacy PDF sources remain reachable with and without a Files directory", () => {
  const path = "資料/会議.pdf";
  const workspace = { scope: "workspace", path };
  expect(memoSourceCandidates(path, false)).toEqual([workspace]);
  expect(memoSourceCandidates(path, true)).toEqual([{ scope: "files", path }, workspace]);
});

test.each([
  ["workspace://docs/book.pdf", "workspace", "docs/book.pdf"],
  ["files://docs/book.pdf", "files", "docs/book.pdf"],
  ["C:\\docs\\book.pdf", "absolute", "C:/docs/book.pdf"],
  ["/docs/book.pdf", "absolute", "/docs/book.pdf"],
])("explicit source %s only opens its own document", (source, scope, path) => {
  for (const hasFiles of [true, false]) {
    expect(memoSourceCandidates(source, hasFiles)).toEqual([{ scope, path }]);
  }
});
