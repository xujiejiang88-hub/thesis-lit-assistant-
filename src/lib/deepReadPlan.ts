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

export interface ClaimPageText {
  page: number;
  text: string;
}

const IMAGE_PLACEHOLDER = '（模型阅读页面图片，原文文字层为空或未抽出）';

const FULLWIDTH_DIGITS = /[０-９]/g;
const THOUSANDS = /(\d)[,，\u00a0\u202f](?=\d{3}(?:\D|$))/g;

/** Fold full-width digits and thousand separators so ６４, 1,200, and 64 still compare as the same value. Ordinary spaces stay separators, because PDF text often places unrelated numbers next to each other. */
function normalizeNumberText(text: string): string {
  return text
    .replace(FULLWIDTH_DIGITS, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xFEE0))
    .replace(/．/g, '.')
    .replace(THOUSANDS, '$1')
    .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
}

/** Digit tokens such as 64, 64.2. A trailing sentence period is punctuation, not part of the number. */
export function claimNumbers(text: string): string[] {
  return [...normalizeNumberText(text).matchAll(/(?<![A-Za-z0-9.])\d+(?:\.\d+)?(?!\d)/g)].map((match) => match[0]!);
}

export function numbersGroundedIn(text: string, source: string): boolean {
  const allowed = new Set(claimNumbers(source));
  return claimNumbers(text).every((token) => allowed.has(token));
}

export function pagesFromCorpus(corpus: string, pages: readonly ClaimPageText[] = []): ClaimPageText[] {
  if (pages.length) return pages.map((page) => ({ page: page.page, text: page.text }));
  const found: ClaimPageText[] = [];
  const pattern = /\[p\.(\d+)\]\s*([\s\S]*?)(?=\[p\.\d+\]|$)/g;
  for (const match of corpus.matchAll(pattern)) {
    const page = Number(match[1]);
    if (Number.isInteger(page) && page > 0) found.push({ page, text: (match[2] ?? '').replace(/\s+/g, ' ').trim() });
  }
  return found;
}

export function groundedSummary(
  modelText: unknown,
  claims: readonly LocatedClaim[],
  corpus: string,
  kind: 'method' | 'limitation',
  fallback: string,
  max: number,
): string {
  const verified = claims.filter((claim) => !claim.unverified);
  const claimCorpus = [corpus, ...verified.flatMap((claim) => [claim.text, claim.evidence])].join('\n');
  const clipped = clip(modelText, max);
  if (clipped && numbersGroundedIn(clipped, claimCorpus)) return clipped;
  const fromKind = verified.filter((claim) => claim.kind === kind).map((claim) => claim.text).filter(Boolean);
  if (fromKind.length) return clip(fromKind.join(' '), max);
  const excerpt = verified[0]?.evidence || verified[0]?.text;
  return excerpt ? clip(excerpt, max) : fallback;
}

export function verifyLocatedClaims(
  value: unknown,
  corpus: string,
  imagePages: readonly number[] = [],
  pages: readonly ClaimPageText[] = [],
): LocatedClaim[] {
  const haystack = corpus.replace(/\s+/g, ' ');
  const pageTexts = pagesFromCorpus(corpus, pages);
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
      const kept = verifyImageClaim(text, kind, page, row.evidence, allowedImages, pageTexts);
      if (kept) claims.push(kept);
    } else {
      const kept = verifyTextClaim(text, kind, row.evidence, row.location, haystack, pageTexts);
      if (kept) claims.push(kept);
    }
    if (claims.length >= 12) break;
  }
  return claims;
}

function verifyTextClaim(
  text: string,
  kind: LocatedClaim['kind'],
  evidenceValue: unknown,
  locationValue: unknown,
  haystack: string,
  pages: readonly ClaimPageText[],
): LocatedClaim | null {
  const evidence = clip(evidenceValue, 400).replace(/\s+/g, ' ').trim();
  const location = clip(locationValue, 80);
  if (!location || evidence.length < 12) return null;
  const index = haystack.toLowerCase().indexOf(evidence.toLowerCase());
  if (index < 0) return null;
  const quoted = haystack.slice(index, index + evidence.length);
  if (!numbersGroundedIn(text, quoted)) return null;
  const matchedPages = pages.filter((page) => page.text.replace(/\s+/g, ' ').toLowerCase().includes(quoted.toLowerCase()));
  const claimed = pageNumberFrom(location);
  const pagesHaveText = pages.some((page) => page.text.trim());
  if (pagesHaveText) {
    const page = claimed && matchedPages.some((item) => item.page === claimed)
      ? claimed
      : matchedPages[0]?.page;
    if (!page) return null;
    return { text, evidence: quoted, location: `p.${page}`, kind };
  }
  return { text, evidence: quoted, location: claimed ? '摘要' : location, kind };
}

function isHan(char: string | undefined): boolean {
  return Boolean(char && /\p{Script=Han}/u.test(char));
}

function isLetterOrNumber(char: string | undefined): boolean {
  return Boolean(char && /[\p{L}\p{N}]/u.test(char));
}

function isDigit(char: string | undefined): boolean {
  return Boolean(char && /\p{Nd}/u.test(char));
}

/** Unit symbols such as μ or µ. ASCII letters stay part of the token, so 12th and 12e-3 are not the quote 12. */
function isUnitLetter(char: string | undefined): boolean {
  return Boolean(char && /\p{L}/u.test(char) && !/[A-Za-z]/.test(char) && !isHan(char));
}

function evidenceAppearsIn(layer: string, evidence: string): boolean {
  const haystack = layer.toLowerCase();
  const needle = evidence.toLowerCase();
  if (!needle) return false;
  if (needle.length >= 12 || /\p{Script=Han}/u.test(needle)) return haystack.includes(needle);
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) return false;
    const before = index > 0 ? haystack[index - 1] : undefined;
    const after = haystack[index + needle.length];
    const leftOk = !before || isHan(before) || !isLetterOrNumber(before);
    const last = needle[needle.length - 1];
    const unitFollowsValue = (isDigit(last) || last === '%' || last === '％') && isUnitLetter(after);
    const rightOk = !after || isHan(after) || !isLetterOrNumber(after) || unitFollowsValue;
    if (leftOk && rightOk) return true;
    from = index + 1;
  }
  return false;
}

function verifyImageClaim(
  text: string,
  kind: LocatedClaim['kind'],
  page: number | null,
  evidenceValue: unknown,
  allowedImages: ReadonlySet<number>,
  pages: readonly ClaimPageText[],
): LocatedClaim | null {
  if (!page || !allowedImages.has(page)) return null;
  const evidence = clip(evidenceValue, 400).replace(/\s+/g, ' ').trim() || IMAGE_PLACEHOLDER;
  const layer = (pages.find((item) => item.page === page)?.text ?? '').replace(/\s+/g, ' ').trim();
  if (!layer) {
    return { text, evidence, location: imageLocation(page), kind, imageDerived: true, unverified: true };
  }
  if (evidence === IMAGE_PLACEHOLDER || !evidenceAppearsIn(layer, evidence)) return null;
  if (!numbersGroundedIn(text, layer) || !numbersGroundedIn(evidence, layer)) return null;
  return { text, evidence, location: imageLocation(page), kind, imageDerived: true };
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
