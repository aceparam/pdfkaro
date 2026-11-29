// A field-heavy form written by hand, for Flatten PDF's timing test (tests/e2e/performance.spec.ts) and its measurements.
// Its own small writer, with no import that needs Node's module paths, so the end-to-end tests can load it.

/** A stream object's body, with its content as it is. */
const stream = (content: string, dict = '') => `<< /Length ${Buffer.byteLength(content, 'latin1')} ${dict} >>\nstream\n${content}\nendstream`;

/** A PDF written by hand from object bodies: `bodies[0]` is object 1, the catalog. */
function pdf(bodies: readonly string[]): Uint8Array {
  const parts: string[] = ['%PDF-1.7\n'];
  const offsets: number[] = [];
  let size = parts[0]!.length;
  bodies.forEach((body, index) => {
    offsets[index + 1] = size;
    const text = `${index + 1} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    size += Buffer.byteLength(text, 'latin1');
  });
  const count = bodies.length + 1;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  parts.push(table, `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  return new Uint8Array(Buffer.from(parts.join(''), 'latin1'));
}

/**
 * A form of `pages` pages with `perPage` one-line text fields on each, every field its own widget with a short value,
 * asking readers to draw them (performance.spec.ts and the measurements).
 */
export function fieldsFile(pages: number, perPage: number): Uint8Array {
  const pageIds = Array.from({ length: pages }, (_, n) => 5 + n);
  const firstWidget = 5 + pages;
  const widgetIds = (page: number) => Array.from({ length: perPage }, (_, k) => firstWidget + page * perPage + k);
  const bodies = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${pageIds.flatMap((_, page) => widgetIds(page)).map((id) => `${id} 0 R`).join(' ')}] /DR << /Font << /Helv 3 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>`,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 10 Tf 20 820 Td (A page of fields) Tj ET'),
  ];
  for (let page = 0; page < pages; page++) {
    bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 3 0 R >> >> /Annots [${widgetIds(page).map((id) => `${id} 0 R`).join(' ')}] >>`);
  }
  for (let page = 0; page < pages; page++) {
    for (let k = 0; k < perPage; k++) {
      const y = 20 + (k % 50) * 15;
      const x = 20 + Math.floor(k / 50) * 140;
      bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (p${page}f${k}) /V (Value ${page}.${k}) /DA (/Helv 9 Tf 0 g) /Rect [${x} ${y} ${x + 130} ${y + 13}] /P ${pageIds[page]} 0 R /F 4 >>`);
    }
  }
  return pdf(bodies);
}
