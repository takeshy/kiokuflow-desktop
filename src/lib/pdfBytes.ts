/**
 * A PDF signature may sit behind a short binary comment or leading whitespace,
 * so scan a small prefix instead of only the first bytes. Content stored in a
 * widget config or a workspace cache can be truncated or replaced by an error
 * payload; catching that here lets the viewer reload the file from disk instead
 * of leaving pdf.js to fail on every retry.
 */
export function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

// Desktop file and decryption APIs supply base64 data URLs. Decode only the
// quartets covering the requested byte range, even when it starts mid-quartet.
export function pdfByteSource(content: string) {
  const comma = content.startsWith("data:") ? content.indexOf(",") : -1;
  if (comma >= 0 && /;base64$/i.test(content.slice(0, comma))) {
    let encoded = content.slice(comma + 1);
    if (/\s/.test(encoded)) encoded = encoded.replace(/\s/g, "");
    const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
    const unpadded = encoded.length - padding;
    if (unpadded % 4 === 1 || (padding > 0 && encoded.length % 4 !== 0) ||
      /[^a-zA-Z0-9+/]/.test(encoded.slice(0, unpadded))) {
      throw new Error("Invalid base64 PDF");
    }
    const length = Math.floor(encoded.length * 3 / 4) - padding;
    return {
      length,
      read(begin: number, end: number) {
        const start = Math.floor(begin / 3);
        const binary = atob(encoded.slice(start * 4, Math.ceil(end / 3) * 4));
        const bytes = new Uint8Array(end - begin);
        for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(begin % 3 + i);
        return bytes;
      },
    };
  }

  // Preserve older widgets that stored raw text or a non-base64 data URL.
  // Percent escapes contain PDF bytes, which can be invalid UTF-8.
  const bytes = comma < 0 ? new TextEncoder().encode(content)
    : Uint8Array.from(
      content.slice(comma + 1).replace(/%([\da-f]{2})/gi, (_, hex: string) =>
        String.fromCharCode(parseInt(hex, 16))),
      char => char.charCodeAt(0),
    );
  return { length: bytes.length, read: (begin: number, end: number) => bytes.slice(begin, end) };
}
