import { normalizeDoi } from './ids';
import { plainText, safeHttpUrl } from './text';
import type { AuthorName, Paper, SearchParams } from '../types';

export function buildSemanticScholarUrl(params: SearchParams): string {
  const url = new URL('https://api.semanticscholar.org/graph/v1/paper/search');
  url.searchParams.set('query', params.query);
  url.searchParams.set('limit', String(params.perPage));
  url.searchParams.set('offset', String((params.page - 1) * params.perPage));
  url.searchParams.set('fields', 'title,authors,year,venue,citationCount,externalIds,abstract,openAccessPdf,url');
  url.searchParams.set('year', `${params.yearFrom}-${params.yearTo}`);
  return url.toString();
}

interface S2Paper {
  paperId?: string;
  title?: string;
  year?: number | null;
  venue?: string | null;
  citationCount?: number | null;
  abstract?: string | null;
  url?: string | null;
  openAccessPdf?: { url?: string | null } | null;
  externalIds?: { DOI?: string | null } | null;
  authors?: Array<{ name?: string | null }> | null;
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
  const oaUrl = safeHttpUrl(work.openAccessPdf?.url);
  return {
    id: doi ? `doi:${doi}` : `s2:${work.paperId || title}`,
    doi,
    title,
    authors,
    year: typeof work.year === 'number' ? work.year : null,
    venue: work.venue?.trim() || '',
    citations: typeof work.citationCount === 'number' ? work.citationCount : null,
    abstract: work.abstract ? plainText(work.abstract) : '',
    isOpenAccess: Boolean(oaUrl),
    oaUrl,
    volume: null,
    issue: null,
    pages: null,
    language: null,
    type: 'article',
    sources: ['semanticscholar'],
  };
}

export async function searchSemanticScholar(params: SearchParams): Promise<Paper[]> {
  let response: Response;
  try {
    response = await fetch(buildSemanticScholarUrl(params), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error('请求超时', { cause: error });
    }
    throw new Error('浏览器未能完成请求（网络中断或跨域被拒绝）', { cause: error });
  }
  if (response.status === 429) {
    throw new Error('触发速率限制（429）。未使用 API key 时限额很低，本次已跳过');
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = (await response.json()) as { data?: S2Paper[] };
  if (!Array.isArray(data.data)) throw new Error('返回的数据无法解析');
  return data.data.map(toPaper).filter((paper): paper is Paper => paper !== null);
}
