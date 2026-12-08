import { isPdfBytes } from './fullText';

export interface PdfPageText {
  page: number;
  text: string;
}

export interface PdfExtraction {
  pageCount: number;
  pages: PdfPageText[];
  text: string;
  captions: Array<{ page: number | null; caption: string }>;
}

const READING_HINT = /method|experiment|result|discussion|conclusion|fig(?:ure)?|方法|实验|结果|讨论|结论|图\s*\d/i;

let workerReady = false;

function browserWorkerSrc(): string {
  return new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
}

/** Vitest does not rewrite the package URL, so map that path onto node_modules. */
function localAsset(href: string): string {
  return href.includes('/src/lib/pdfjs-dist/') ? href.replace('/src/lib/pdfjs-dist/', '/node_modules/pdfjs-dist/') : href;
}

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!workerReady) {
    pdfjs.GlobalWorkerOptions.workerSrc = localAsset(browserWorkerSrc());
    workerReady = true;
  }
  return pdfjs;
}

export function selectReadingPages(
  pages: readonly PdfPageText[],
  maxPages = 8,
  maxChars = 12_000,
): PdfPageText[] {
  if (!pages.length) return [];
  const chosen = new Set<number>([pages[0]!.page]);
  const ranked = [...pages].sort((left, right) => scorePage(right) - scorePage(left));
  for (const page of ranked) {
    if (chosen.size >= maxPages) break;
    chosen.add(page.page);
  }
  const ordered = pages.filter((page) => chosen.has(page.page));
  const selected: PdfPageText[] = [];
  let used = 0;
  for (const page of ordered) {
    if (used >= maxChars) break;
    const text = page.text.slice(0, maxChars - used);
    selected.push({ page: page.page, text });
    used += text.length;
  }
  return selected;
}

function scorePage(page: PdfPageText): number {
  return (page.page === 1 ? 2 : 0) + (READING_HINT.test(page.text) ? 3 : 0) + Math.min(page.text.length, 500) / 500;
}

export function captionsFromPages(pages: readonly PdfPageText[]): Array<{ page: number | null; caption: string }> {
  const captions: Array<{ page: number | null; caption: string }> = [];
  for (const page of pages) {
    const matches = page.text.match(/(?:Fig(?:ure)?\.?\s*\d+[^\n]{0,180}|图\s*\d+[^\n]{0,80})/gi) ?? [];
    for (const match of matches) {
      const caption = match.replace(/\s+/g, ' ').trim();
      if (caption.length < 6) continue;
      if (captions.some((item) => item.caption === caption)) continue;
      captions.push({ page: page.page, caption: caption.slice(0, 240) });
      if (captions.length >= 8) return captions;
    }
  }
  return captions;
}

export async function extractPdf(data: Uint8Array): Promise<PdfExtraction> {
  if (!isPdfBytes(data)) throw new Error('请上传 PDF 文件。');
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data });
  const pdf = await task.promise;
  const pages: PdfPageText[] = [];
  const limit = Math.min(pdf.numPages, 20);
  for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) pages.push({ page: pageNumber, text });
  }
  const selected = selectReadingPages(pages);
  const captions = captionsFromPages(selected);
  return {
    pageCount: pdf.numPages,
    pages: selected,
    text: selected.map((page) => `[p.${page.page}] ${page.text}`).join('\n'),
    captions,
  };
}
