import { findOpenAccess } from './unpaywall';
import { isEmail, safeHttpUrl } from './text';
import type { Paper } from '../types';

const BLOCKED_HOST =
  /(^|\.)(sci-hub\.[a-z0-9.-]+|scihub\.[a-z0-9.-]+|libgen\.[a-z0-9.-]+|annas-archive\.org|z-lib\.org|library\.lol|pdfdrive\.[a-z0-9.-]+|booksc\.[a-z0-9.-]+)/i;

const MAX_PDF_BYTES = 12 * 1024 * 1024;

export function isBlockedFullTextHost(hostname: string): boolean {
  return BLOCKED_HOST.test(hostname.toLowerCase());
}

/** HTTPS URLs that are not known pirate hosts. Automatic download still requires a PDF body. */
export function isLegalAutomaticPdfUrl(raw: string | null | undefined): string | null {
  const url = safeHttpUrl(raw ?? null);
  if (!url) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') return null;
  if (isBlockedFullTextHost(parsed.hostname)) return null;
  return parsed.toString();
}

export function arxivPdfUrl(raw: string | null | undefined): string | null {
  const url = safeHttpUrl(raw ?? null);
  if (!url) return null;
  const parsed = new URL(url);
  if (!/(^|\.)arxiv\.org$/i.test(parsed.hostname)) return null;
  const abs = parsed.pathname.match(/^\/abs\/(.+?)(?:\.pdf)?$/i);
  const pdf = parsed.pathname.match(/^\/pdf\/(.+?)(?:\.pdf)?$/i);
  const id = (abs?.[1] ?? pdf?.[1] ?? '').replace(/\.pdf$/i, '');
  if (!id || id.includes('..')) return null;
  return `https://arxiv.org/pdf/${id}.pdf`;
}

export function pmcPdfUrl(raw: string | null | undefined): string | null {
  const url = safeHttpUrl(raw ?? null);
  if (!url) return null;
  const parsed = new URL(url);
  if (!/(ncbi\.nlm\.nih\.gov|europepmc\.org|nih\.gov)$/i.test(parsed.hostname)) return null;
  const pmc = parsed.pathname.match(/\/(?:pmc\/)?articles\/(PMC\d+)/i);
  if (!pmc?.[1]) return null;
  return `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmc[1].toUpperCase()}/pdf/`;
}

function looksLikePdfPath(url: string): boolean {
  const path = new URL(url).pathname.toLowerCase();
  return path.endsWith('.pdf') || path.includes('/pdf');
}

/** Candidate legal PDF URLs already attached to a record, plus arXiv/PMC rewrites. */
export function candidatePdfUrls(paper: Pick<Paper, 'pdfUrl' | 'oaUrl' | 'recordUrl'>): string[] {
  const out: string[] = [];
  const push = (value: string | null) => {
    if (value && !out.includes(value)) out.push(value);
  };
  for (const seed of [paper.pdfUrl, paper.oaUrl, paper.recordUrl]) {
    push(arxivPdfUrl(seed));
    push(pmcPdfUrl(seed));
    const legal = isLegalAutomaticPdfUrl(seed);
    if (legal && looksLikePdfPath(legal)) push(legal);
  }
  return out;
}

export function isPdfBytes(data: Uint8Array): boolean {
  return data.length > 5 && data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46 && data[4] === 0x2d;
}

export async function fetchLegalPdf(url: string, signal?: AbortSignal): Promise<Uint8Array> {
  const legal = isLegalAutomaticPdfUrl(url);
  if (!legal) throw new Error('该地址不在允许自动读取的开放获取范围内。');
  const timeout = AbortSignal.timeout(25_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(legal, {
      headers: { Accept: 'application/pdf,application/octet-stream;q=0.9' },
      signal: combined,
      redirect: 'follow',
      credentials: 'omit',
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error('浏览器未能下载该开放获取 PDF（常见原因是出版商禁止跨域）。请改用「上传 PDF」。', { cause: error });
  }
  signal?.throwIfAborted();
  let finalUrl: URL;
  try {
    finalUrl = new URL(response.url || legal);
  } catch {
    throw new Error('开放获取 PDF 的最终地址无法识别。');
  }
  if (finalUrl.protocol !== 'https:' || isBlockedFullTextHost(finalUrl.hostname)) {
    throw new Error('下载被重定向到了不允许的地址，已中止。');
  }
  if (!response.ok) throw new Error(`开放获取 PDF 下载失败（HTTP ${response.status}）。`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_PDF_BYTES) throw new Error('开放获取 PDF 超过 12 MB，请改为上传你需要的章节。');
  if (!isPdfBytes(bytes)) throw new Error('该链接返回的不是 PDF。请打开出版商或 OA 页面，或上传你已合法获得的 PDF。');
  return bytes;
}

export async function discoverOaPdfUrl(paper: Paper, email: string, signal?: AbortSignal): Promise<string | null> {
  const existing = candidatePdfUrls(paper)[0];
  if (existing) return existing;
  if (!paper.doi || !isEmail(email)) return null;
  try {
    const found = await findOpenAccess(paper.doi, email, signal);
    if (!found?.isOpenAccess) return null;
    return candidatePdfUrls({ pdfUrl: found.pdfUrl, oaUrl: found.landingUrl, recordUrl: null })[0] ?? null;
  } catch {
    return null;
  }
}
