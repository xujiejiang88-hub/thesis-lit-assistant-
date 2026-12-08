import type { LocatedClaim } from '../types';
import { clip, objectOf } from './llmJson';
import type { PdfPageText } from './pdfExtract';

/** OpenAI Responses `input_file` and Gemini inline PDF are different protocols from the chat-completions API every backend here uses, so page images go through image parts instead. */
export const NATIVE_PDF_INPUT_NOTE =
  '未使用原生 PDF 文件输入。现有后端都走 OpenAI 兼容的 chat completions，只接受图片片段，不接受 PDF 文件；本地桥接也是同一形状。扫描页和图表页会渲染成 JPEG 再发送。';

export const CHUNK_CHARS = 6_000;
export const DEFAULT_MAX_PAGES = 40;
export const DEFAULT_MAX_IMAGES = 6;
export const LOW_TEXT_CHARS = 40;
const FIGURE_HINT = /(?:fig(?:ure)?\.?\s*\d+|table\s*\d+|图\s*\d+|表\s*\d+)/i;
const CLAIM_KINDS = new Set<LocatedClaim['kind']>(['method', 'result', 'limitation', 'support', 'contrast']);

export interface DeepReadLimits {
  maxPages: number;
  maxImages: number;
}

export function clampDeepReadLimits(value: { maxPages?: unknown; maxImages?: unknown } | null | undefined): DeepReadLimits {
  const pages = Number(value?.maxPages);
  const images = Number(value?.maxImages);
  return {
    maxPages: Number.isFinite(pages) ? Math.min(80, Math.max(1, Math.round(pages))) : DEFAULT_MAX_PAGES,
    maxImages: Number.isFinite(images) ? Math.min(8, Math.max(0, Math.round(images))) : DEFAULT_MAX_IMAGES,
  };
}

export interface PagePlan {
  scannedPages: number[];
  figurePages: number[];
  renderPages: number[];
}

export function planVisionPages(
  pages: readonly PdfPageText[],
  imageOpPages: readonly number[],
  maxImages: number,
): PagePlan {
  const images = new Set(imageOpPages);
  const scannedPages = pages.filter((page) => page.text.trim().length < LOW_TEXT_CHARS).map((page) => page.page);
  const figurePages = pages
    .filter((page) => FIGURE_HINT.test(page.text) || images.has(page.page))
    .map((page) => page.page);
  const renderPages: number[] = [];
  for (const page of [...new Set([...scannedPages, ...figurePages])]) {
    if (renderPages.length >= maxImages) break;
    renderPages.push(page);
  }
  return { scannedPages, figurePages, renderPages };
}

export interface ReadChunk {
  index: number;
  pages: PdfPageText[];
  text: string;
  imagePages: number[];
}

export function chunkPages(pages: readonly PdfPageText[], imagePages: readonly number[], maxChars = CHUNK_CHARS): ReadChunk[] {
  const chunks: ReadChunk[] = [];
  let current: PdfPageText[] = [];
  let size = 0;
  const flush = () => {
    if (!current.length) return;
    const pageNumbers = new Set(current.map((page) => page.page));
    chunks.push({
      index: chunks.length + 1,
      pages: current,
      text: current
        .filter((page) => page.text.trim())
        .map((page) => `[p.${page.page}] ${page.text}`)
        .join('\n'),
      imagePages: imagePages.filter((page) => pageNumbers.has(page)),
    });
    current = [];
    size = 0;
  };
  for (const page of pages) {
    const length = page.text.length + 8;
    if (current.length && size + length > maxChars) flush();
    current.push(page);
    size += length;
  }
  flush();
  return chunks.length ? chunks : [{ index: 1, pages: [], text: '', imagePages: [] }];
}

export function estimateDeepReadCost(options: {
  pageCount: number | null;
  textChars?: number;
  maxPages: number;
  maxImages: number;
}): { pages: number; images: number; chunks: number; inputTokens: number; capped: boolean } {
  const known = options.pageCount && options.pageCount > 0 ? options.pageCount : null;
  const pages = Math.min(options.maxPages, known ?? options.maxPages);
  const images = Math.min(options.maxImages, pages);
  const chars = options.textChars && options.textChars > 0 ? Math.min(options.textChars, pages * 4_000) : pages * 1_800;
  const chunks = Math.max(1, Math.ceil(chars / CHUNK_CHARS));
  const inputTokens = Math.ceil(chars / 4) + images * 1_100 + chunks * 400;
  return { pages, images, chunks, inputTokens, capped: known === null || known > options.maxPages };
}

export function pageList(pages: readonly number[]): string {
  return pages.length ? pages.map((page) => `p.${page}`).join('、') : '';
}

export function imageLocation(page: number): string {
  return `page image (model-read) p.${page}`;
}

export function verifyLocatedClaims(
  value: unknown,
  corpus: string,
  imagePages: readonly number[] = [],
): LocatedClaim[] {
  const haystack = corpus.replace(/\s+/g, ' ');
  const allowedImages = new Set(imagePages);
  const rows = Array.isArray(value) ? value.map(objectOf) : [];
  const claims: LocatedClaim[] = [];
  for (const row of rows) {
    const text = clip(row.text, 500);
    const kind = CLAIM_KINDS.has(row.kind as LocatedClaim['kind']) ? (row.kind as LocatedClaim['kind']) : null;
    if (!text || !kind) continue;
    const page = pageNumberFrom(row.location) ?? pageNumberFrom(row.evidence);
    const imageDerived = row.imageDerived === true || /page image/i.test(String(row.location ?? ''));
    if (imageDerived) {
      if (!page || !allowedImages.has(page)) continue;
      const evidence = clip(row.evidence, 400).replace(/\s+/g, ' ').trim() || '（模型阅读页面图片，原文文字层为空或未抽出）';
      claims.push({ text, evidence, location: imageLocation(page), kind, imageDerived: true });
    } else {
      const evidence = clip(row.evidence, 400).replace(/\s+/g, ' ').trim();
      const location = clip(row.location, 80);
      if (!location || evidence.length < 12) continue;
      const index = haystack.toLowerCase().indexOf(evidence.toLowerCase());
      if (index < 0) continue;
      claims.push({ text, evidence: haystack.slice(index, index + evidence.length), location, kind });
    }
    if (claims.length >= 12) break;
  }
  return claims;
}

function pageNumberFrom(value: unknown): number | null {
  const match = String(value ?? '').match(/p(?:age)?\.?\s*(\d+)/i);
  const page = match ? Number(match[1]) : NaN;
  return Number.isInteger(page) && page > 0 ? page : null;
}

export function spreadPageSentences(pages: readonly PdfPageText[], limit = 12): Array<{ page: number; sentence: string }> {
  const usable = pages.flatMap((page) => {
    const sentence = page.text
      .split(/(?<=[.。；;])\s+/)
      .map((item) => item.replace(/\s+/g, ' ').trim())
      .find((item) => item.length >= 24 && item.length <= 320);
    return sentence ? [{ page: page.page, sentence }] : [];
  });
  if (usable.length <= limit) return usable;
  const picked: Array<{ page: number; sentence: string }> = [];
  for (let index = 0; index < limit; index += 1) {
    const at = Math.round((index * (usable.length - 1)) / (limit - 1));
    const row = usable[at];
    if (row && !picked.some((item) => item.page === row.page && item.sentence === row.sentence)) picked.push(row);
  }
  return picked;
}
