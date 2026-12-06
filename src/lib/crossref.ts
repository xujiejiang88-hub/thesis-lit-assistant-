import { requestText } from './network';
import { normalizeDoi } from './ids';
import { asText, firstText, hasCjk, isEmail, plainText, safeHttpUrl } from './text';
import type { AuthorName, Paper, SearchParams, SortKey } from '../types';

export function crossrefFilter(yearFrom: number, yearTo: number): string {
  return `from-pub-date:${yearFrom}-01-01,until-pub-date:${yearTo}-12-31`;
}

export function crossrefSort(sort: SortKey): string {
  if (sort === 'citations') return 'is-referenced-by-count';
  if (sort === 'year' || sort === 'year_asc') return 'published';
  return 'relevance';
}

export function buildCrossrefUrl(params: SearchParams): string {
  const url = new URL('https://api.crossref.org/works');
  url.searchParams.set('query.bibliographic', params.query);
  url.searchParams.set('filter', crossrefFilter(params.yearFrom, params.yearTo));
  url.searchParams.set('rows', String(params.perPage));
  url.searchParams.set('offset', String((params.page - 1) * params.perPage));
  url.searchParams.set('sort', crossrefSort(params.sort));
  url.searchParams.set('order', params.sort === 'year_asc' ? 'asc' : 'desc');
  url.searchParams.set(
    'select',
    'DOI,title,author,container-title,issued,abstract,is-referenced-by-count,type,volume,issue,page,URL',
  );
  if (params.mailto) url.searchParams.set('mailto', params.mailto);
  return url.toString();
}

interface CrossrefAuthor {
  given?: string;
  family?: string;
  name?: string;
}

interface CrossrefWork {
  DOI?: string;
  title?: string[] | string;
  author?: CrossrefAuthor[];
  'container-title'?: string[] | string;
  issued?: { 'date-parts'?: Array<Array<number | null>> };
  abstract?: string;
  'is-referenced-by-count'?: number;
  type?: string;
  volume?: string;
  issue?: string;
  page?: string;
  URL?: string;
}

function authorName(author: CrossrefAuthor): AuthorName | null {
  const given = asText(author.given);
  const family = asText(author.family);
  const literal = asText(author.name);
  if (!given && !family && !literal) return null;
  let displayName = literal ?? '';
  if (family || given) {
    if (hasCjk(family ?? '') || hasCjk(given ?? '')) displayName = `${family ?? ''}${given ?? ''}`;
    else displayName = [given, family].filter(Boolean).join(' ');
  }
  return { displayName: displayName.trim(), given, family };
}

function yearOf(issued: CrossrefWork['issued']): number | null {
  const row = issued?.['date-parts']?.[0];
  if (!Array.isArray(row)) return null;
  const year = row[0];
  return typeof year === 'number' && year > 0 ? year : null;
}

function toPaper(work: CrossrefWork): Paper | null {
  const title = plainText(firstText(work.title));
  if (!title) return null;
  const doi = normalizeDoi(work.DOI);
  const authors = (work.author ?? [])
    .map(authorName)
    .filter((author): author is AuthorName => author !== null);
  return {
    id: doi ? `doi:${doi}` : `crossref:${title}`,
    doi,
    title,
    authors,
    year: yearOf(work.issued),
    venue: plainText(firstText(work['container-title'])),
    citations: typeof work['is-referenced-by-count'] === 'number' ? work['is-referenced-by-count'] : null,
    abstract: work.abstract ? plainText(work.abstract) : '',
    isOpenAccess: false,
    oaUrl: null,
    recordUrl: safeHttpUrl(work.URL),
    volume: asText(work.volume),
    issue: asText(work.issue),
    pages: asText(work.page),
    language: null,
    type: work.type ?? null,
    sources: ['crossref'],
  };
}

async function readResponse(url: string, signal?: AbortSignal): Promise<{ status: number; body: string }> {
  const { response, body } = await requestText(url, { headers: { Accept: 'application/json' }, signal });
  return { status: response.status, body };
}

export function parseCrossrefBody(body: string): Paper[] {
  const data = JSON.parse(body) as { message?: { items?: CrossrefWork[] } };
  const items = data.message?.items;
  if (!Array.isArray(items)) throw new Error('返回的数据无法解析');
  return items.map(toPaper).filter((paper): paper is Paper => paper !== null);
}

export async function searchCrossref(params: SearchParams, signal?: AbortSignal): Promise<Paper[]> {
  let response = await readResponse(buildCrossrefUrl(params), signal);
  if (response.status === 400 && response.body.toLowerCase().includes('select')) {
    const retry = new URL(buildCrossrefUrl(params));
    retry.searchParams.delete('select');
    response = await readResponse(retry.toString(), signal);
  }
  if (response.status === 429) throw new Error('请求过于频繁，请稍后再试');
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  try {
    return parseCrossrefBody(response.body);
  } catch {
    throw new Error('返回的数据无法解析');
  }
}

export async function lookupCrossref(doi: string, email: string, signal?: AbortSignal): Promise<Paper> {
  const url = new URL('https://api.crossref.org/works/' + encodeURIComponent(doi));
  if (isEmail(email)) url.searchParams.set('mailto', email.trim());
  const { status, body } = await readResponse(url.toString(), signal);
  if (status !== 200) throw new Error(status === 404 ? 'Crossref 未收录此 DOI' : `HTTP ${status}`);
  try {
    const result = JSON.parse(body) as { message?: CrossrefWork };
    const paper = result?.message ? toPaper(result.message) : null;
    if (paper?.doi === doi) return paper;
  } catch {
    throw new Error('Crossref 返回的题录无法解析，请稍后重试。');
  }
  throw new Error('Crossref 未返回对应的有效题录');
}
