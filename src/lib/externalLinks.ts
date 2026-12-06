import type { Paper } from '../types';
import { safeHttpUrl } from './text';

export function doiUrl(doi: string): string {
  return `https://doi.org/${encodeURI(doi.trim())}`;
}

export function isLikelyPdfUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /\.pdf(?:$|[?#])/i.test(url) || /\/pdf\b/i.test(url);
}

/**
 * Returns the primary landing page URL for a paper when distinct from DOI / PDF links.
 */
export function paperLandingUrl(paper: Pick<Paper, 'recordUrl' | 'doi' | 'oaUrl' | 'pdfUrl'>): string | null {
  const record = safeHttpUrl(paper.recordUrl ?? null);
  if (!record) return null;
  const doiLink = paper.doi ? doiUrl(paper.doi) : null;
  if (doiLink && record.toLowerCase() === doiLink.toLowerCase()) return null;
  if (paper.pdfUrl && record === paper.pdfUrl) return null;
  if (paper.oaUrl && record === paper.oaUrl) return null;
  return record;
}

/**
 * Builds a manual-open Google Scholar search URL with the user's current keywords.
 * Note: Opens in browser for manual browsing/export only; never auto-logs in or scrapes.
 */
export function googleScholarSearchUrl(query: string): string {
  const clean = query.trim();
  if (!clean) return 'https://scholar.google.com/';
  return `https://scholar.google.com/scholar?q=${encodeURIComponent(clean)}`;
}

/**
 * Builds a manual-open CNKI search URL with the user's current keywords.
 * Note: Opens in browser for manual browsing/export only; never auto-logs in or scrapes.
 */
export function cnkiSearchUrl(query: string): string {
  const clean = query.trim();
  if (!clean) return 'https://kns.cnki.net/';
  return `https://kns.cnki.net/kns8s/defaultresult/index?kw=${encodeURIComponent(clean)}`;
}
