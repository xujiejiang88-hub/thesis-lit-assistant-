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
  imageOpPages: number[];
  truncated: boolean;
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

export async function extractPdf(data: Uint8Array, maxPages = 40): Promise<PdfExtraction> {
  if (!isPdfBytes(data)) throw new Error('请上传 PDF 文件。');
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: data.slice() });
  const pdf = await task.promise;
  const imageOps = imageOperatorCodes(pdfjs.OPS as Record<string, number> | undefined);
  const pages: PdfPageText[] = [];
  const imageOpPages: number[] = [];
  const limit = Math.min(pdf.numPages, Math.max(1, maxPages));
  for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    pages.push({ page: pageNumber, text });
    if (await pageHasImage(page, imageOps)) imageOpPages.push(pageNumber);
  }
  const text = pages
    .filter((page) => page.text.trim())
    .map((page) => `[p.${page.page}] ${page.text}`)
    .join('\n')
    .slice(0, 100_000);
  return {
    pageCount: pdf.numPages,
    pages,
    text,
    captions: captionsFromPages(pages),
    imageOpPages,
    truncated: pdf.numPages > limit,
  };
}

function imageOperatorCodes(ops: Record<string, number> | undefined): Set<number> {
  const codes = new Set<number>();
  for (const name of ['paintImageXObject', 'paintInlineImageXObject', 'paintImageXObjectRepeat', 'paintXObject']) {
    const code = ops?.[name];
    if (typeof code === 'number') codes.add(code);
  }
  return codes;
}

async function pageHasImage(page: { getOperatorList(): Promise<{ fnArray: number[] }> }, codes: Set<number>): Promise<boolean> {
  if (!codes.size) return false;
  try {
    const list = await page.getOperatorList();
    return list.fnArray.some((code) => codes.has(code));
  } catch {
    return false;
  }
}

export function canRenderPdfPages(): boolean {
  return typeof document !== 'undefined' && typeof HTMLCanvasElement !== 'undefined';
}

/** Renders one page to a JPEG data URL. Returns null where there is no canvas (unit tests, some workers). */
export async function renderPdfPageJpeg(data: Uint8Array, pageNumber: number): Promise<string | null> {
  if (!canRenderPdfPages()) return null;
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: data.slice() });
  const pdf = await task.promise;
  try {
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(1.35, 1100 / Math.max(base.width, 1));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    await page.render({ canvasContext: context, canvas, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', dataUrlBytes(canvas) > 450_000 ? 0.42 : 0.62);
    return dataUrl.startsWith('data:image/jpeg') ? dataUrl : null;
  } finally {
    await task.destroy();
  }
}

function dataUrlBytes(canvas: HTMLCanvasElement): number {
  return Math.ceil((canvas.width * canvas.height * 0.2));
}
