// Reading a plain text file's bytes as text (add-text-tools): UTF-8, with or without its mark, or UTF-16 with its
// mark. Read by the picker's first-bytes check (accept.ts) and by Text and Markdown to PDF's engine, so both agree on
// what a text file is. Plain functions, no page.

type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be';

/** The encoding a file's first bytes name, else UTF-8. */
export function encodingOf(bytes: Uint8Array): Encoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  return 'utf-8';
}

/** The whole file as text, its mark left out, or undefined when it is not text in the encoding it names. */
export function decodeText(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder(encodingOf(bytes), { fatal: true }).decode(bytes);
  } catch (error) {
    // Bytes that are not text in this encoding; anything else (out of memory) goes on.
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}

/**
 * Whether a file's first bytes read as text: no control characters but tab, line ends and form feed, and nothing that
 * is not its encoding. `stream` allows the last character to be cut short, as the first bytes of a longer file can be.
 */
export function startsAsText(firstBytes: Uint8Array): boolean {
  try {
    const text = new TextDecoder(encodingOf(firstBytes), { fatal: true }).decode(firstBytes, { stream: true });
    // eslint-disable-next-line no-control-regex -- finding control characters is the point
    return !/[\u0000-\u0008\u000B\u000E-\u001A\u001C-\u001F]/.test(text);
  } catch {
    return false;
  }
}
