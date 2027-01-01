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
  /** Publishing house, university, or standards body. Omitted on older saved papers. */
  publisher?: string | null;
  /** City of publication (RIS CY, BibTeX address, EndNote %C). Omitted on older saved papers. */
  publicationPlace?: string | null;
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

export type ReadBasis = 'title-only' | 'abstract' | 'full-text' | 'full-text+figures';

export interface LocatedClaim {
  text: string;
  /** Verbatim span from extracted text, or the model's OCR line for an image-read page. */
  evidence: string;
  location: string;
  kind: 'method' | 'result' | 'limitation' | 'support' | 'contrast';
  /** True when the evidence comes from a rendered page image, not the text layer. */
  imageDerived?: boolean;
  /** True when a page image was read but the text layer was empty, so the numbers were not checked. */
  unverified?: boolean;
}

export interface DeepRead {
  basis: ReadBasis;
  sourceKind: 'none' | 'abstract' | 'oa-pdf' | 'upload';
  sourceLabel: string;
  pageCount: number | null;
  methods: string;
  keyResults: Array<{ text: string; location: string; evidence: string }>;
  limitations: string;
  relation: 'supports' | 'contrasts' | 'background' | 'unclear';
  relationDetail: string;
  claims: LocatedClaim[];
  figureNotes: Array<{ caption: string; page: number | null; sentToModel: boolean }>;
  /** Text of the pages that were processed, used to verify quotes. Empty when only the abstract was read. */
  sourceText: string;
  pagesRead?: number;
  chunkCount?: number;
  /** True when the page cap stopped the read before the last page of the file. */
  truncated?: boolean;
  scannedPages?: number[];
  figurePages?: number[];
  missingFullText: boolean;
  oaPdfUrl: string | null;
  landingUrl: string | null;
  caveat: string;
  updatedAt: string;
  userEdited?: boolean;
}

export interface UploadedFigure {
  dataUrl: string;
  caption: string;
}

export interface StoredFullText {
  sourceKind: 'oa-pdf' | 'upload';
  sourceLabel: string;
  text: string;
  pages: Array<{ page: number; text: string }>;
  figureCaptions: Array<{ page: number | null; caption: string }>;
  oaPdfUrl: string | null;
  landingUrl: string | null;
  /** Page count of the PDF file, which can be higher than `pages.length` when the cap truncates it. */
  pageCount?: number | null;
  truncated?: boolean;
  /** Pages whose content stream paints an image. Used to plan vision pages without the PDF bytes. */
  imageOpPages?: number[];
  updatedAt: string;
}
