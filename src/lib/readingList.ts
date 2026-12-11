import { normalizeDoi } from './ids';
import { safeHttpUrl } from './text';
import type { AuthorName, Paper, PaperSummary, PaperSource } from '../types';

export const READING_KEY = 'tla.reading.v1';
export const EXPORT_KIND = 'thesis-lit-assistant-reading-list';

export interface ReadingItem {
  id: string;
  paper: Paper;
  notes: string;
  tags: string[];
  addedAt: string;
  summary: PaperSummary | null;
}

export interface ParsedReadingList {
  items: ReadingItem[];
  rejected: number;
}

function asAuthor(value: unknown): AuthorName | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.displayName !== 'string' || !record.displayName.trim()) return null;
  return {
    displayName: record.displayName.trim(),
    given: typeof record.given === 'string' ? record.given : null,
    family: typeof record.family === 'string' ? record.family : null,
  };
}

function asSource(value: unknown): PaperSource | null {
  if (value === 'openalex' || value === 'crossref' || value === 'semanticscholar' || value === 'imported') return value;
  return null;
}

function asPaper(value: unknown): Paper | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.title !== 'string' || !record.title.trim()) return null;
  if (!Array.isArray(record.authors)) return null;
  const sources = Array.isArray(record.sources)
    ? record.sources.map(asSource).filter((source): source is PaperSource => source !== null)
    : [];
  const doi = typeof record.doi === 'string' ? normalizeDoi(record.doi) : null;
  return {
    id: typeof record.id === 'string' && record.id ? record.id : doi ? `doi:${doi}` : `title:${record.title}`,
    doi,
    title: record.title.trim(),
    authors: record.authors.map(asAuthor).filter((author): author is AuthorName => author !== null),
    year: typeof record.year === 'number' ? record.year : null,
    venue: typeof record.venue === 'string' ? record.venue : '',
    citations: typeof record.citations === 'number' ? record.citations : null,
    abstract: typeof record.abstract === 'string' ? record.abstract : '',
    isOpenAccess: record.isOpenAccess === true,
    oaUrl: typeof record.oaUrl === 'string' ? safeHttpUrl(record.oaUrl) : null,
    pdfUrl: typeof record.pdfUrl === 'string' ? safeHttpUrl(record.pdfUrl) : null,
    recordUrl: typeof record.recordUrl === 'string' ? safeHttpUrl(record.recordUrl) : null,
    volume: typeof record.volume === 'string' ? record.volume : null,
    issue: typeof record.issue === 'string' ? record.issue : null,
    pages: typeof record.pages === 'string' ? record.pages : null,
    language: typeof record.language === 'string' ? record.language : null,
    type: typeof record.type === 'string' ? record.type : null,
    ...(typeof record.publisher === 'string' && record.publisher.trim() ? { publisher: record.publisher.trim() } : {}),
    ...(typeof record.publicationPlace === 'string' && record.publicationPlace.trim()
      ? { publicationPlace: record.publicationPlace.trim() }
      : {}),
    sources,
  };
}

function asSummary(value: unknown): PaperSummary | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.question !== 'string') return null;
  return {
    question: record.question,
    method: typeof record.method === 'string' ? record.method : '',
    findings: typeof record.findings === 'string' ? record.findings : '',
    relevance: typeof record.relevance === 'string' ? record.relevance : '',
    noAbstract: record.noAbstract === true,
    caveat: typeof record.caveat === 'string' ? record.caveat : null,
  };
}

function asItem(value: unknown): ReadingItem | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const paper = asPaper(record.paper);
  if (!paper || typeof record.id !== 'string' || !record.id) return null;
  const tags = Array.isArray(record.tags)
    ? record.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0).slice(0, 12)
    : [];
  return {
    id: record.id,
    paper,
    notes: typeof record.notes === 'string' ? record.notes.slice(0, 4000) : '',
    tags,
    addedAt: typeof record.addedAt === 'string' ? record.addedAt : '',
    summary: asSummary(record.summary),
  };
}

export function parseReadingList(raw: unknown): ParsedReadingList {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
      ? (raw as { items: unknown[] }).items
      : null;
  if (!list) return { items: [], rejected: 1 };
  const items: ReadingItem[] = [];
  let rejected = 0;
  for (const entry of list) {
    const item = asItem(entry);
    if (!item) {
      rejected += 1;
      continue;
    }
    items.push(item);

  }
  return { items, rejected };
}

export function loadReadingList(): ReadingItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(READING_KEY);
    if (!raw) return [];
    return parseReadingList(JSON.parse(raw) as unknown).items;
  } catch {
    return [];
  }
}

export function saveReadingList(items: ReadingItem[]): string | null {
  try {
    localStorage.setItem(
      READING_KEY,
      JSON.stringify({ kind: EXPORT_KIND, version: 1, items }),
    );
    return null;
  } catch {
    return '阅读清单无法写入浏览器存储。可能是隐私模式或空间已满。';
  }
}

export function exportReadingList(items: ReadingItem[]): string {
  return JSON.stringify({ kind: EXPORT_KIND, version: 1, items }, null, 2);
}
