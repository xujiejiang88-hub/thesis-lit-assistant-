/** Builds a one-page Helvetica PDF for tests. Text must be ASCII without parentheses. */
export function buildSimplePdf(sentence: string): Uint8Array {
  return buildPdfPages([sentence]);
}

/** One content stream per page. null or '' is an image-only page with no text layer. */
export function buildPdfPages(pageTexts: readonly (string | null)[]): Uint8Array {
  const texts = pageTexts.length ? pageTexts : [''];
  const fontId = 3 + texts.length * 2;
  const kids = texts.map((_, index) => `${3 + index * 2} 0 R`).join(' ');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    `2 0 obj << /Type /Pages /Kids [${kids}] /Count ${texts.length} >> endobj\n`,
  ];
  texts.forEach((text, index) => {
    const pageId = 3 + index * 2;
    const contentId = pageId + 1;
    const stream = contentStream(text);
    objects.push(
      `${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 520 240] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >> endobj\n`,
      `${contentId} 0 obj << /Length ${byteLength(stream)} >> stream\n${stream}\nendstream endobj\n`,
    );
  });
  objects.push(`${fontId} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n`);
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(byteLength(body));
    body += object;
  }
  const xrefStart = byteLength(body);
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    xref += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(body + xref + trailer);
}

function contentStream(text: string | null): string {
  const safe = (text ?? '').replace(/[()\\]/g, ' ').trim();
  if (!safe) return 'BT ET';
  const lines = safe.match(/.{1,90}/g) ?? [safe];
  const draws = lines.map((line, index) => (index === 0 ? `(${line}) Tj` : `0 -16 Td (${line}) Tj`)).join(' ');
  return `BT /F1 12 Tf 36 200 Td ${draws} ET`;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}
