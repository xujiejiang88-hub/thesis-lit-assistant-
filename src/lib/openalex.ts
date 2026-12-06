import { requestText } from './network';
import { reconstructAbstract } from './abstract';
import { normalizeDoi } from './ids';
import { asText, hasCjk, plainText, safeHttpUrl } from './text';
import type { AuthorName, Paper, SearchParams, SortKey } from '../types';

export function normalizeOpenAlexQuery(raw: string): string {
  return raw
    .replace(/[“”"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function openAlexFilter(params: Pick<SearchParams, 'yearFrom' | 'yearTo' | 'minCitations' | 'oaOnly'>): string {
  const parts = [`publication_year:${params.yearFrom}-${params.yearTo}`];
  if (params.minCitations > 0) parts.push(`cited_by_count:>${params.minCitations - 1}`);
  if (params.oaOnly) parts.push('is_oa:true');
  return parts.join(',');
}

export function openAlexSort(sort: SortKey): string {
  if (sort === 'citations') return 'cited_by_count:desc';
  if (sort === 'year') return 'publication_year:desc';
  if (sort === 'year_asc') return 'publication_year:asc';
  return 'relevance_score:desc';
}

const OPENALEX_SELECT_FIELDS = [
  'id',
  'doi',
  'display_name',
  'authorships',
  'publication_year',
  'primary_location',
  'best_oa_location',
  'locations',
  'cited_by_count',
  'abstract_inverted_index',
  'open_access',
  'biblio',
  'type',
  'language',
].join(',');

export function buildOpenAlexUrl(params: SearchParams): string {
  const url = new URL('https://api.openalex.org/works');
  url.searchParams.set('search', normalizeOpenAlexQuery(params.query));
  url.searchParams.set('filter', openAlexFilter(params));
  url.searchParams.set('sort', openAlexSort(params.sort));
  url.searchParams.set('per-page', String(params.perPage));
  url.searchParams.set('page', String(params.page));
  url.searchParams.set('select', OPENALEX_SELECT_FIELDS);
  if (params.mailto) url.searchParams.set('mailto', params.mailto);
  return url.toString();
}

/**
 * OpenAlex API tutorials batch DOI filter URL (`filter=doi:https://doi.org/...|...`, up to 50 DOIs per request).
 */
export function buildOpenAlexDoiBatchUrl(dois: readonly string[], mailto = ''): string | null {
  const clean = [...new Set(dois.map((doi) => normalizeDoi(doi)).filter((doi): doi is string => Boolean(doi)))].slice(0, 50);
  if (clean.length === 0) return null;
  const url = new URL('https://api.openalex.org/works');
  url.searchParams.set('filter', `doi:${clean.map((doi) => `https://doi.org/${doi}`).join('|')}`);
  url.searchParams.set('per-page', String(clean.length));
  url.searchParams.set('select', OPENALEX_SELECT_FIELDS);
  if (mailto.trim()) url.searchParams.set('mailto', mailto.trim());
  return url.toString();
}

interface OpenAlexLocation {
  raw_source_name?: string | null;
  pdf_url?: string | null;
  landing_page_url?: string | null;
  is_oa?: boolean;
  source?: { display_name?: string | null; type?: string | null } | null;
}

export function splitAuthorDisplayName(name: string): string[] {
  const trimmed = name.trim();
  if (!trimmed) return [];
  const parts = trimmed.split(/\s+/).filter(Boolean);
  const separateNames = parts.length > 1 && parts.every((part) => hasCjk(part) && !/[A-Za-z0-9]/.test(part));
  return separateNames ? parts : [trimmed];
}

export function pickVenue(
  primary: OpenAlexLocation | null | undefined,
  locations: OpenAlexLocation[] | null | undefined,
): string {
  const journal = (locations ?? []).find((location) => location.source?.type === 'journal');
  const chosen = journal ?? primary ?? null;
  const raw = chosen?.raw_source_name?.trim() ?? '';
  const display = chosen?.source?.display_name?.trim() ?? '';
  if (raw && hasCjk(raw)) return raw;
  return display || raw;
}

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  display_name?: string;
  publication_year?: number | null;
  language?: string | null;
  type?: string | null;
  cited_by_count?: number | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null } | null;
  biblio?: {
    volume?: string | null;
    issue?: string | null;
    first_page?: string | null;
    last_page?: string | null;
  } | null;
  primary_location?: OpenAlexLocation | null;
  best_oa_location?: OpenAlexLocation | null;
  locations?: OpenAlexLocation[] | null;
  authorships?: Array<{
    author?: { display_name?: string | null } | null;
    raw_author_name?: string | null;
  }> | null;
}

function pagesOf(first: string | null, last: string | null): string | null {
  if (first && last && first !== last) return `${first}-${last}`;
  return first;
}

function toPaper(work: OpenAlexWork): Paper | null {
  const title = plainText(work.display_name ?? '');
  if (!title) return null;
  const authors: AuthorName[] = [];
  for (const authorship of work.authorships ?? []) {
    const rawName = (authorship.author?.display_name || authorship.raw_author_name || '').trim();
    for (const name of splitAuthorDisplayName(rawName)) {
      authors.push({ displayName: name, given: null, family: null });
    }
  }
  const doi = normalizeDoi(work.doi);
  const isOpenAccess = work.open_access?.is_oa === true || work.best_oa_location?.is_oa === true;
  const locations = [work.best_oa_location, work.primary_location, ...(work.locations ?? [])];
  const pdfUrl = isOpenAccess
    ? locations.flatMap((location) => {
        const url = location?.is_oa !== false ? safeHttpUrl(location?.pdf_url) : null;
        return url ? [url] : [];
      })[0] ?? null
    : null;
  const oaUrl = isOpenAccess
    ? safeHttpUrl(
        work.best_oa_location?.landing_page_url ||
        work.open_access?.oa_url ||
        work.best_oa_location?.pdf_url ||
        work.primary_location?.pdf_url ||
        null,
      )
    : null;
  const firstPage = asText(work.biblio?.first_page);
  const lastPage = asText(work.biblio?.last_page);
  return {
    id: doi ? `doi:${doi}` : `openalex:${work.id || title}`,
    doi,
    title,
    authors,
    year: typeof work.publication_year === 'number' ? work.publication_year : null,
    venue: pickVenue(work.primary_location, work.locations),
    citations: typeof work.cited_by_count === 'number' ? work.cited_by_count : null,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    isOpenAccess,
    oaUrl,
    pdfUrl,
    recordUrl: safeHttpUrl(work.primary_location?.landing_page_url) ?? safeHttpUrl(work.id),
    volume: asText(work.biblio?.volume),
    issue: asText(work.biblio?.issue),
    pages: pagesOf(firstPage, lastPage),
    language: work.language ?? null,
    type: work.type ?? null,
    sources: ['openalex'],
  };
}

async function readResponse(url: string, signal?: AbortSignal): Promise<{ status: number; body: string }> {
  const { response, body } = await requestText(url, { headers: { Accept: 'application/json' }, signal });
  return { status: response.status, body };
}

function errorDetail(body: string, status: number): string {
  try {
    const data = JSON.parse(body) as { error?: string; message?: string };
    const detail = data.error || data.message || '';
    if (detail) return detail.slice(0, 180);
  } catch {
    /* The body is not JSON. */
  }
  if (status === 429) return '请求过于频繁，或该网络今天的免费额度已经用完';
  return `HTTP ${status}`;
}

export function parseOpenAlexBody(body: string): Paper[] {
  const data = JSON.parse(body) as { results?: OpenAlexWork[] };
  if (!Array.isArray(data.results)) throw new Error('返回的数据无法解析');
  return data.results.map(toPaper).filter((paper): paper is Paper => paper !== null);
}

export async function searchOpenAlex(params: SearchParams, signal?: AbortSignal): Promise<Paper[]> {
  let response = await readResponse(buildOpenAlexUrl(params), signal);
  if (response.status === 400 && response.body.toLowerCase().includes('select')) {
    const retry = new URL(buildOpenAlexUrl(params));
    retry.searchParams.delete('select');
    response = await readResponse(retry.toString(), signal);
  }
  if (response.status !== 200) throw new Error(errorDetail(response.body, response.status));
  try {
    return parseOpenAlexBody(response.body);
  } catch {
    throw new Error('返回的数据无法解析');
  }
}
