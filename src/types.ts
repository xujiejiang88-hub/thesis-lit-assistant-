export type SourceId = 'openalex' | 'crossref' | 'semanticscholar';

export type PaperSource = SourceId | 'imported';

export type SortKey = 'relevance' | 'citations' | 'year' | 'year_asc';

export interface AuthorName {
  displayName: string;
  given: string | null;
  family: string | null;
}

export interface Paper {
  id: string;
  doi: string | null;
  title: string;
  authors: AuthorName[];
  year: number | null;
  venue: string;
  citations: number | null;
  abstract: string;
  isOpenAccess: boolean;
  oaUrl: string | null;
  pdfUrl?: string | null;
  recordUrl?: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  language: string | null;
  type: string | null;
  sources: PaperSource[];
}

export interface SearchParams {
  query: string;
  yearFrom: number;
  yearTo: number;
  minCitations: number;
  oaOnly: boolean;
  sort: SortKey;
  page: number;
  perPage: number;
  mailto: string;
  sources: Record<SourceId, boolean>;
}

export interface KeywordSuggestion {
  englishKeywords: string[];
  chineseKeywords: string[];
  booleanQueryEn: string;
  booleanQueryZh: string;
  suggestedQuery: string;
}

export interface PaperSummary {
  question: string;
  method: string;
  findings: string;
  limitations?: string;
  relevance: string;
  noAbstract: boolean;
  caveat: string | null;
}

export interface DeepNote {
  question: string;
  method: string;
  findings: string;
  limitations: string;
  relevance: string;
  evidenceSource: 'abstract' | 'abstract+oa' | 'title-only';
  caveat: string | null;
  citedNumbers?: number[];
  updatedAt: string;
  userEdited?: boolean;
}
