import { Cite, plugins, type CSL, type CSLName, type CSLType } from '@citation-js/core';
import '@citation-js/plugin-bibtex';
import '@citation-js/plugin-csl';
import '@citation-js/plugin-ris';
import gbt7714CslXml from '../../vendor/csl/china-national-standard-gb-t-7714-2015-numeric.csl?raw';
import type { AuthorName, Paper } from '../types';
import { normalizeDoi, normalizeTitle } from './ids';
import { hasCjk, plainText, safeHttpUrl, tightenCjk } from './text';

export interface CslAuthor {
  displayName: string;
  given?: string | null;
  family?: string | null;
}

export interface ReferenceInput {
  authors: CslAuthor[];
  title: string;
  venue?: string | null;
  year?: number | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  doi?: string | null;
  oaUrl?: string | null;
  pdfUrl?: string | null;
  recordUrl?: string | null;
  abstract?: string | null;
  language?: string | null;
  type?: string | null;
  publisher?: string | null;
  publicationPlace?: string | null;
}

export const GBT7714_STYLE_ID = 'china-national-standard-gb-t-7714-2015-numeric';

const ZH_CN_LOCALE_XML = `<?xml version="1.0" encoding="utf-8"?>
<locale xmlns="http://purl.org/net/xbiblio/csl" version="1.0" xml:lang="zh-CN">
  <terms>
    <term name="et-al">等</term>
    <term name="and">和</term>
    <term name="anonymous">佚名</term>
    <term name="anonymous" form="short">佚名</term>
    <term name="no date">出版日期不详</term>
    <term name="accessed">引用日期</term>
    <term name="edition" form="short">版</term>
    <term name="in">见</term>
    <term name="page" form="short">页</term>
    <term name="volume" form="short">卷</term>
    <term name="issue" form="short">期</term>
  </terms>
</locale>`;

let configured = false;

interface CslPluginConfig {
  styles?: { has(id: string): boolean; add(id: string, xml: string): void };
  locales?: { has(id: string): boolean; add(id: string, xml: string): void };
}

interface BibtexPluginConfig {
  format?: {
    asciiOnly?: boolean;
    useIdAsLabel?: boolean;
    checkLabel?: boolean;
  };
}

export function ensureCitationJsConfigured(): void {
  if (configured) return;
  configured = true;

  const cslConfig = plugins.config.get('@csl') as CslPluginConfig | undefined;
  if (cslConfig?.styles && !cslConfig.styles.has(GBT7714_STYLE_ID)) {
    cslConfig.styles.add(GBT7714_STYLE_ID, gbt7714CslXml);
  }
  if (cslConfig?.locales && !cslConfig.locales.has('zh-CN')) {
    cslConfig.locales.add('zh-CN', ZH_CN_LOCALE_XML);
  }

  const bibConfig = plugins.config.get('@bibtex') as BibtexPluginConfig | undefined;
  if (bibConfig?.format) {
    bibConfig.format.asciiOnly = false;
    bibConfig.format.useIdAsLabel = true;
    bibConfig.format.checkLabel = false;
  }
}

export function referenceIsChinese(input: Pick<ReferenceInput, 'language' | 'title'>): boolean {
  const language = (input.language ?? '').toLowerCase();
  if (language.startsWith('zh')) return true;
  return hasCjk(input.title);
}

export function authorIsChinese(author: CslAuthor): boolean {
  return hasCjk(author.displayName) || hasCjk(author.family ?? '') || hasCjk(author.given ?? '');
}

const NAME_PARTICLES = new Set([
  'de', 'del', 'della', 'di', 'da', 'do', 'dos', 'das', 'du',
  'la', 'le', 'van', 'von', 'der', 'den', 'ter', 'ten', 'al', 'bin',
]);

export function parseWesternAuthor(author: CslAuthor): { family: string; given: string } {
  const rawFamily = (author.family ?? '').trim();
  const rawGiven = (author.given ?? '').trim();
  if (rawFamily) return { family: rawFamily, given: rawGiven };

  const cleaned = author.displayName.trim();
  if (!cleaned) return { family: '', given: '' };
  if (cleaned.includes(',')) {
    const [familyPart, ...givenParts] = cleaned.split(',');
    return { family: (familyPart ?? '').trim(), given: givenParts.join(',').trim() };
  }

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { family: parts[0] ?? '', given: '' };

  let familyStart = parts.length - 1;
  while (familyStart > 1 && NAME_PARTICLES.has((parts[familyStart - 1] ?? '').toLowerCase())) {
    familyStart -= 1;
  }
  return {
    family: parts.slice(familyStart).join(' '),
    given: parts.slice(0, familyStart).join(' '),
  };
}

export function toCslAuthor(author: CslAuthor): CSLName | null {
  if (authorIsChinese(author)) {
    const raw = author.displayName.trim() || `${author.family ?? ''}${author.given ?? ''}`.trim();
    const name = tightenCjk(raw);
    return name ? { literal: name } : null;
  }
  const { family, given } = parseWesternAuthor(author);
  if (!family && !given) return null;
  if (!given) return { family };
  return { family, given };
}

export function toCslType(type?: string | null): CSLType {
  const value = (type ?? '').toLowerCase().trim();
  if (value.includes('dissertation') || value.includes('thesis')) return 'thesis';
  if (value.includes('book-chapter') || value === 'chapter') return 'chapter';
  if (value === 'book' || value.includes('monograph')) return 'book';
  if (value.includes('proceedings') || value.includes('conference')) return 'paper-conference';
  if (value === 'report') return 'report';
  if (value === 'electronic' || value === 'webpage' || value === 'online' || value === 'post' || value === 'post-weblog') {
    return 'webpage';
  }
  if (value === 'standard' || value.includes('标准')) return 'standard';
  if (value === 'patent' || value.includes('专利')) return 'patent';
  if (value === 'newspaper' || value === 'article-newspaper' || value.includes('报纸')) return 'article-newspaper';
  return 'article-journal';
}

export function fromCslType(type?: string | null): string {
  const value = (type ?? '').toLowerCase().trim();
  if (value === 'thesis') return 'dissertation';
  if (value === 'chapter') return 'book-chapter';
  if (value === 'book') return 'book';
  if (value === 'paper-conference') return 'proceedings-article';
  if (value === 'report') return 'report';
  if (value === 'webpage' || value === 'post' || value === 'post-weblog') return 'electronic';
  if (value === 'standard') return 'standard';
  if (value === 'patent') return 'patent';
  if (value === 'article-newspaper') return 'newspaper';
  return 'journal-article';
}

export function normalizePages(pages?: string | null): string {
  if (!pages) return '';
  return pages.trim().replace(/\s*[–—-]+\s*/g, '-');
}

export function toCslItem(
  input: ReferenceInput,
  options: {
    id?: string;
    citationKey?: string;
    includeUrl?: boolean;
    includeAbstract?: boolean;
    allowAnonymous?: boolean;
  } = {},
): CSL {
  const chinese = referenceIsChinese(input);
  const type = toCslType(input.type);
  const authors = input.authors.map(toCslAuthor).filter((item): item is CSLName => item !== null);
  const title = plainText(input.title) || (chinese ? '无题名' : 'Untitled');
  const venue = plainText(input.venue ?? '');
  const publisherName = plainText(input.publisher ?? '');
  const place = plainText(input.publicationPlace ?? '');
  const doi = normalizeDoi(input.doi);
  const pages = normalizePages(input.pages);
  const oaOrRecordUrl =
    safeHttpUrl(input.pdfUrl) ??
    safeHttpUrl(input.oaUrl) ??
    safeHttpUrl(input.recordUrl) ??
    null;
  // GB/T appends a URL for web pages. Journal DOIs already render as [J/OL];
  // an extra OA link would repeat that access path.

  const item: CSL = {
    id: options.id ?? options.citationKey ?? (doi ? `doi:${doi}` : 'ref-1'),
    type,
    title,
    language: input.language?.trim() || (chinese ? 'zh-CN' : 'en-US'),
  };

  if (options.citationKey) {
    item['citation-key'] = options.citationKey;
  }
  if (authors.length > 0) {
    item.author = authors;
  } else if (options.allowAnonymous) {
    item.author = [{ literal: chinese ? '佚名' : 'ANON' }];
  }
  if (type === 'book' || type === 'thesis' || type === 'report' || type === 'standard') {
    const publishingHouse = publisherName || venue;
    if (publishingHouse) item.publisher = publishingHouse;
  } else if (type === 'paper-conference') {
    if (venue) item['container-title'] = venue;
    if (publisherName) item.publisher = publisherName;
  } else {
    if (venue) item['container-title'] = venue;
    if (publisherName && publisherName !== venue) item.publisher = publisherName;
  }
  if (place) item['publisher-place'] = place;
  if (type === 'article-newspaper') item.genre = 'newspaper';
  if (input.year && input.year > 0) {
    item.issued = { 'date-parts': [[Math.round(input.year)]] };
  }
  if (input.volume?.trim()) item.volume = input.volume.trim();
  if (input.issue?.trim()) item.issue = input.issue.trim();
  if (pages) item.page = pages;
  if (doi) item.DOI = doi;
  if ((options.includeUrl || type === 'webpage') && oaOrRecordUrl) {
    item.URL = oaOrRecordUrl;
  }
  if (options.includeAbstract && input.abstract?.trim()) {
    item.abstract = plainText(input.abstract);
  }

  return item;
}

function cslNameToAuthor(raw: unknown): AuthorName | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const literal = typeof entry.literal === 'string' ? entry.literal.trim() : '';
  if (literal) {
    return { displayName: hasCjk(literal) ? tightenCjk(literal) : literal, given: null, family: null };
  }
  const family = typeof entry.family === 'string' ? entry.family.trim() : '';
  const given = typeof entry.given === 'string' ? entry.given.trim() : '';
  const particle = typeof entry['non-dropping-particle'] === 'string' ? entry['non-dropping-particle'].trim() : '';
  const fullFamily = [particle, family].filter(Boolean).join(' ');
  if (!fullFamily && !given) return null;
  if (hasCjk(fullFamily) || hasCjk(given)) {
    const joined = tightenCjk(`${fullFamily}${given}`);
    return { displayName: joined, given: null, family: null };
  }
  if (given && fullFamily) {
    return { displayName: `${given} ${fullFamily}`, given, family: fullFamily };
  }
  return { displayName: fullFamily || given, given: given || null, family: fullFamily || null };
}

function yearFromCslDate(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null;
  const date = value as Record<string, unknown>;
  const dateParts = date['date-parts'];
  if (Array.isArray(dateParts) && Array.isArray(dateParts[0])) {
    const first = Number(dateParts[0][0]);
    if (Number.isInteger(first) && first >= 1000 && first <= 2199) return first;
  }
  const raw = typeof date.raw === 'string' ? date.raw : typeof date.literal === 'string' ? date.literal : '';
  const match = raw.match(/\b(?:1\d{3}|20\d{2}|21\d{2})\b/);
  return match ? Number(match[0]) : null;
}

function extractCslYear(item: Record<string, unknown>): number | null {
  return (
    yearFromCslDate(item.issued) ??
    yearFromCslDate(item['event-date']) ??
    yearFromCslDate(item['available-date'])
  );
}

function cslPlain(item: Record<string, unknown>, key: string): string {
  const value = item[key];
  if (typeof value === 'string' || typeof value === 'number') return plainText(String(value));
  if (Array.isArray(value)) {
    const text = value.find((entry) => typeof entry === 'string' && entry.trim());
    return typeof text === 'string' ? plainText(text) : '';
  }
  return '';
}

function namesFromCsl(value: unknown): AuthorName[] {
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[;；]/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((displayName) => ({ displayName, given: null, family: null }));
  }
  if (!Array.isArray(value)) return [];
  return value.map(cslNameToAuthor).filter((author): author is AuthorName => author !== null);
}

export function cslItemToPaper(item: Record<string, unknown>): Paper | null {
  const title = plainText(typeof item.title === 'string' ? item.title : '');
  if (!title) return null;

  const authors = namesFromCsl(item.author);
  const resolvedAuthors = authors.length > 0 ? authors : namesFromCsl(item.reporter);

  const rawUrl = typeof item.URL === 'string' ? item.URL : '';
  const recordUrl = safeHttpUrl(rawUrl);
  const rawDoi = typeof item.DOI === 'string' ? item.DOI : '';
  const doi =
    normalizeDoi(rawDoi) ??
    (recordUrl && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(recordUrl) ? normalizeDoi(recordUrl) : null);

  const year = extractCslYear(item);
  const genre = cslPlain(item, 'genre').toLowerCase();
  let type = fromCslType(typeof item.type === 'string' ? item.type : null);
  if (genre === 'newspaper' || genre.includes('报纸')) type = 'newspaper';
  const containerTitle = cslPlain(item, 'container-title');
  const eventTitle = cslPlain(item, 'event-title') || cslPlain(item, 'event');
  const publisher = cslPlain(item, 'publisher');
  const publicationPlace = cslPlain(item, 'publisher-place') || cslPlain(item, 'event-place');
  // Conference proceedings live in container-title or event-title, not the publisher.
  const venue = containerTitle || eventTitle || publisher;
  const page = typeof item.page === 'string' || typeof item.page === 'number' ? normalizePages(String(item.page)) : '';
  const volume = typeof item.volume === 'string' || typeof item.volume === 'number' ? String(item.volume).trim() : '';
  const issue = typeof item.issue === 'string' || typeof item.issue === 'number' ? String(item.issue).trim() : '';
  const language = typeof item.language === 'string' && item.language.trim()
    ? item.language.trim()
    : hasCjk(title)
      ? 'zh'
      : null;
  const abstract = typeof item.abstract === 'string' ? plainText(item.abstract) : '';

  return {
    id: doi
      ? `doi:${doi}`
      : `imported:${JSON.stringify([normalizeTitle(title), year ?? '', resolvedAuthors[0]?.displayName ?? ''])}`,
    doi,
    title,
    authors: resolvedAuthors,
    year,
    venue,
    citations: null,
    abstract,
    isOpenAccess: false,
    oaUrl: null,
    recordUrl,
    volume: volume || null,
    issue: issue || null,
    pages: page || null,
    language,
    type,
    publisher: publisher || null,
    publicationPlace: publicationPlace || null,
    sources: ['imported'],
  };
}

export function createCite(input: unknown): Cite {
  ensureCitationJsConfigured();
  return new Cite(input as ConstructorParameters<typeof Cite>[0]);
}
