import { test } from "vitest";
import { assertEquals } from "../testing/assert";
import { hasPdfHeader, pdfByteSource } from "./pdfBytes.ts";

test("PDF detection accepts a signature near the beginning", () => {
  assertEquals(hasPdfHeader(new TextEncoder().encode("%PDF-1.7\n")), true);
  assertEquals(hasPdfHeader(new TextEncoder().encode("\n %PDF-2.0\n")), true);
});

test("PDF detection rejects truncated or foreign content", () => {
  assertEquals(hasPdfHeader(new TextEncoder().encode("%PDF")), false);
  assertEquals(hasPdfHeader(new TextEncoder().encode("not a pdf")), false);
  assertEquals(hasPdfHeader(new Uint8Array(0)), false);
});

test("PDF range decoding handles unaligned offsets, padding and legacy line breaks", () => {
  const bytes = Uint8Array.from({ length: 256 * 1024 + 1 }, (_, i) => i % 251);
  const encoded = Buffer.from(bytes).toString("base64");
  for (const body of [encoded, encoded.replace(/=+$/, ""), encoded.slice(0, 4) + "\r\n" + encoded.slice(4)]) {
    const source = pdfByteSource("data:application/pdf;base64," + body);
    assertEquals(source.length, bytes.length);
    for (const start of [0, 1, 2, bytes.length - 4]) {
      const end = Math.min(start + 7, bytes.length);
      assertEquals([...source.read(start, end)], [...bytes.slice(start, end)]);
    }
  }
});

test("PDF byte sources preserve raw and percent-encoded documents", () => {
  for (const content of ["%PDF-1.7", "data:application/pdf,%25PDF-1.7"]) {
    const source = pdfByteSource(content);
    assertEquals(hasPdfHeader(source.read(0, source.length)), true);
  }
  const binary = pdfByteSource("data:application/pdf,%25PDF-%00%80%ff");
  assertEquals([...binary.read(5, binary.length)], [0, 128, 255]);
});
