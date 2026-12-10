import { dedupePapers } from './dedupe';
import { normalizeDoi } from './ids';
import { searchCrossref } from './crossref';
import { searchOpenAlex } from './openalex';
import { searchSemanticScholar } from './semanticscholar';
import type { AuthorName, Paper, PaperSource, SearchParams, SortKey, SourceId } from '../types';

export interface SearchReport {
  papers: Paper[];
  warnings: string[];
  fetched: Record<SourceId, number | null>;
  hasMore: boolean;
}

const SOURCE_LABEL: Record<SourceId, string> = {
  openalex: 'OpenAlex',
  crossref: 'Crossref',
  semanticscholar: 'Semantic Scholar',
};

function authorScore(authors: AuthorName[]): number {
  return authors.length * 10 + authors.filter((author) => author.family).length;
}

export function mergePapers(left: Paper, right: Paper): Paper {
  const doi = normalizeDoi(left.doi) ?? normalizeDoi(right.doi);
  const authors = authorScore(left.authors) >= authorScore(right.authors) ? left.authors : right.authors;
  const abstract = left.abstract.length >= right.abstract.length ? left.abstract : right.abstract;
  const citationValues = [left.citations, right.citations].filter((value): value is number => value != null);
  const isOpenAccess = left.isOpenAccess || right.isOpenAccess;
  return {
    id: doi ? `doi:${doi}` : left.id,
    doi,
    title: left.title || right.title,
    authors,
    year: left.year ?? right.year,
    venue: left.venue || right.venue,
    citations: citationValues.length > 0 ? Math.max(...citationValues) : null,
    abstract,
    isOpenAccess,
    oaUrl: (left.isOpenAccess ? left.oaUrl : null) || (right.isOpenAccess ? right.oaUrl : null),
    pdfUrl: left.pdfUrl || right.pdfUrl || null,
    recordUrl: left.recordUrl || right.recordUrl || null,
    volume: left.volume || right.volume,
    issue: left.issue || right.issue,
    pages: left.pages || right.pages,
    language: left.language === 'zh' || right.language === 'zh' ? 'zh' : left.language || right.language,
    type: left.type || right.type,
    ...(left.publisher || right.publisher ? { publisher: left.publisher || right.publisher } : {}),
    ...(left.publicationPlace || right.publicationPlace
      ? { publicationPlace: left.publicationPlace || right.publicationPlace }
      : {}),
    sources: [...new Set([...left.sources, ...right.sources])],
  };
}

function passes(paper: Paper, params: SearchParams): boolean {
  if (paper.year != null && (paper.year < params.yearFrom || paper.year > params.yearTo)) return false;
  if (paper.year == null) return false;
  if ((paper.citations ?? 0) < params.minCitations) return false;
  if (params.oaOnly && !paper.isOpenAccess) return false;
  return true;
}

export interface PostSearchFilter {
  sort: SortKey;
  oaOnly: boolean;
  source: 'all' | PaperSource;
  minCitations: number;
  text: string;
}

export function sortPapers(papers: readonly Paper[], sort: SortKey): Paper[] {
  if (sort === 'relevance') return [...papers];
  const copy = [...papers];
  if (sort === 'citations') {
    copy.sort((left, right) => (right.citations ?? -1) - (left.citations ?? -1));
  } else if (sort === 'year_asc') {
    copy.sort((left, right) => {
      const ly = left.year ?? Number.MAX_SAFE_INTEGER;
      const ry = right.year ?? Number.MAX_SAFE_INTEGER;
      return ly - ry;
    });
  } else {
    copy.sort((left, right) => (right.year ?? -1) - (left.year ?? -1));
  }
  return copy;
}

export function filterAndSortPapers(papers: readonly Paper[], filter: PostSearchFilter): Paper[] {
  const needle = filter.text.trim().toLowerCase();
  const filtered = papers.filter((paper) => {
    if (filter.oaOnly && !paper.isOpenAccess) return false;
    if (filter.source !== 'all' && !paper.sources.includes(filter.source)) return false;
    if (filter.minCitations > 0 && (paper.citations ?? 0) < filter.minCitations) return false;
    if (needle) {
      const hay = `${paper.title} ${paper.venue} ${paper.abstract} ${paper.authors.map((a) => a.displayName).join(' ')}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  return sortPapers(filtered, filter.sort);
}

async function attempt(source: SourceId, run: () => Promise<Paper[]>): Promise<{
  source: SourceId;
  papers: Paper[];
  warning?: string;
}> {
  try {
    const papers = await run();
    return { source, papers };
  } catch (error) {
    const message = error instanceof Error ? error.message : '请求失败';
    return { source, papers: [], warning: `${SOURCE_LABEL[source]}：${message}` };
  }
}

export async function searchPapers(input: SearchParams, signal?: AbortSignal, options?: { matchByTitle?: boolean }): Promise<SearchReport> {
  signal?.throwIfAborted();
  const query = input.query.trim();
  if (!query) throw new Error('检索词为空');
  const enabled = (Object.keys(input.sources) as SourceId[]).filter((source) => input.sources[source]);
  if (enabled.length === 0) throw new Error('请至少选择一个文献数据库');
  const yearFrom = Math.min(input.yearFrom, input.yearTo);
  const yearTo = Math.max(input.yearFrom, input.yearTo);
  const params: SearchParams = {
    ...input,
    query,
    yearFrom,
    yearTo,
    page: Math.max(1, input.page),
    perPage: Math.min(25, Math.max(1, input.perPage)),
    minCitations: Math.max(0, input.minCitations),
  };

  const jobs = enabled.map((source) => {
    if (source === 'openalex') return attempt(source, () => searchOpenAlex(params, signal));
    if (source === 'crossref') return attempt(source, () => searchCrossref(params, signal));
    return attempt(source, () => searchSemanticScholar(params, signal));
  });
  const outcomes = await Promise.all(jobs);
  signal?.throwIfAborted();
  const warnings = outcomes.flatMap((outcome) => (outcome.warning ? [outcome.warning] : []));
  const fetched: Record<SourceId, number | null> = {
    openalex: null,
    crossref: null,
    semanticscholar: null,
  };
  for (const outcome of outcomes) {
    fetched[outcome.source] = outcome.warning ? null : outcome.papers.length;
  }
  const merged = dedupePapers(
    outcomes.flatMap((outcome) => outcome.papers),
    mergePapers,
    options,
  );
  const papers = sortPapers(merged.filter((paper) => passes(paper, params)), params.sort);
  return {
    papers,
    warnings,
    fetched,
    hasMore: outcomes.some((outcome) => outcome.papers.length >= params.perPage),
  };
}
