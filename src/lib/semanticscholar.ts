import { delay, requestText } from './network';
import { normalizeDoi } from './ids';
import { asText, plainText, safeHttpUrl } from './text';
import type { AuthorName, Paper, SearchParams } from '../types';

const S2_FIELDS = [
  'title',
  'authors',
  'year',
  'venue',
  'journal',
  'publicationTypes',
  'citationCount',
  'externalIds',
  'abstract',
  'isOpenAccess',
  'openAccessPdf',
  'url',
].join(',');

/**
 * Builds a Semantic Scholar Graph API v1 paper search URL following
 * allenai/s2-folks API guidance (fields projection, year window, minCitationCount, openAccessPdf filter).
 */
export function buildSemanticScholarUrl(params: SearchParams): string {
  const url = new URL('https://api.semanticscholar.org/graph/v1/paper/search');
  url.searchParams.set('query', params.query.trim());
  url.searchParams.set('limit', String(Math.min(100, Math.max(1, params.perPage))));
  url.searchParams.set('offset', String(Math.max(0, (params.page - 1) * params.perPage)));
  url.searchParams.set('fields', S2_FIELDS);
  url.searchParams.set('year', `${params.yearFrom}-${params.yearTo}`);
  if (params.minCitations > 0) url.searchParams.set('minCitationCount', String(params.minCitations));
  if (params.oaOnly) url.searchParams.set('openAccessPdf', '');
  return url.toString();
}

interface S2Paper {
  paperId?: string;
  title?: string;
  year?: number | null;
  venue?: string | null;
  journal?: { name?: string | null; volume?: string | null; pages?: string | null } | null;
  publicationTypes?: string[] | null;
  citationCount?: number | null;
  abstract?: string | null;
  url?: string | null;
  isOpenAccess?: boolean | null;
  openAccessPdf?: { url?: string | null } | null;
  externalIds?: { DOI?: string | null } | null;
  authors?: Array<{ name?: string | null }> | null;
}

function mapS2Type(types?: string[] | null): string {
  const lower = (types ?? []).map((item) => item.toLowerCase());
  if (lower.some((item) => item.includes('conference'))) return 'proceedings-article';
  if (lower.some((item) => item.includes('book'))) return 'book';
  if (lower.some((item) => item.includes('review'))) return 'review';
  return 'journal-article';
}

function toPaper(work: S2Paper): Paper | null {
  const title = plainText(work.title ?? '');
  if (!title) return null;
  const authors: AuthorName[] = [];
  for (const author of work.authors ?? []) {
    const name = author.name?.trim() ?? '';
    if (!name) continue;
    authors.push({ displayName: name, given: null, family: null });
  }
  const doi = normalizeDoi(work.externalIds?.DOI);
  const pdfUrl = safeHttpUrl(work.openAccessPdf?.url);
  const isOpenAccess = Boolean(pdfUrl) || work.isOpenAccess === true;
  return {
    id: doi ? `doi:${doi}` : `s2:${work.paperId || title}`,
    doi,
    title,
    authors,
    year: typeof work.year === 'number' ? work.year : null,
    venue: (work.journal?.name || work.venue || '').trim(),
    citations: typeof work.citationCount === 'number' ? work.citationCount : null,
    abstract: work.abstract ? plainText(work.abstract) : '',
    isOpenAccess,
    oaUrl: pdfUrl,
    pdfUrl,
    recordUrl: safeHttpUrl(work.url),
    volume: asText(work.journal?.volume),
    issue: null,
    pages: asText(work.journal?.pages),
    language: null,
    type: mapS2Type(work.publicationTypes),
    sources: ['semanticscholar'],
  };
}

export async function searchSemanticScholar(params: SearchParams, signal?: AbortSignal): Promise<Paper[]> {
  const url = buildSemanticScholarUrl(params);
  let { response, body } = await requestText(url, {
    headers: { Accept: 'application/json' }, signal, timeout: 20000,
  });
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('Retry-After'));
    if (Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= 3) {
      await delay(retryAfter * 1000, signal);
      ({ response, body } = await requestText(url, {
        headers: { Accept: 'application/json' }, signal, timeout: 20000,
      }));
    }
  }
  if (response.status === 429) {
    throw new Error('触发速率限制（429）。未使用 API key 时限额很低，本次已跳过');
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = JSON.parse(body) as { data?: S2Paper[] };
  if (!Array.isArray(data.data)) throw new Error('返回的数据无法解析');
  return data.data.map(toPaper).filter((paper): paper is Paper => paper !== null);
}
