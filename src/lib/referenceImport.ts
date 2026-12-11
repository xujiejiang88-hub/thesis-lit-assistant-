import type { AuthorName, Paper } from '../types';
import { createCite, cslItemToPaper } from './csl';
import { normalizeDoi, normalizeTitle } from './ids';
import { hasCjk, plainText, safeHttpUrl } from './text';

type Fields = Record<string, string[]>;

function first(fields: Fields, ...keys: string[]): string {
  return keys.flatMap((key) => fields[key] ?? []).find(Boolean) ?? '';
}

function authorName(value: string): AuthorName {
  const [family, ...givenParts] = value.split(/,\s*/);
  const given = givenParts.join(', ').trim();
  return given && family && !hasCjk(value)
    ? { displayName: `${given} ${family}`, given, family }
    : { displayName: value, given: null, family: null };
}

export function referenceType(raw: string): string {
  const type = raw.toLowerCase();
  if (/^(thes|dissertation|thesis)$|学位|硕士|博士|thesis|dissertation/.test(type)) return 'dissertation';
  if (/^(chap|echap|book-section)$|chapter|book section|图书章节/.test(type)) return 'book-chapter';
  if (/conference|proceedings|会议|^(conf|cpa|cpaper)$/.test(type)) return 'proceedings-article';
  if (/^(elec|web|online|webpage|electronic)$|电子文献|电子资源|网页|web\s*page|electronic\s+(?:source|article|resource)/.test(type)) {
    return 'electronic';
  }
  if (/^(stand|standard)$|标准/.test(type)) return 'standard';
  if (/^(pat|patent)$|专利/.test(type)) return 'patent';
  if (/^(news|newspaper)$|报纸|newspaper/.test(type)) return 'newspaper';
  if (/\bbook\b|图书|专著/.test(type)) return 'book';
  if (/report|报告|^rprt$/.test(type)) return 'report';
  return 'journal-article';
}

function isGenericReferenceType(type: string | null): boolean {
  return !type || type === 'journal-article' || type === 'article';
}

/** Keep a specific citation-js type when the line parser only has its journal default. */
function preferredType(primary: string | null, fallback: string | null): string | null {
  if (!isGenericReferenceType(primary)) return primary;
  if (!isGenericReferenceType(fallback)) return fallback;
  return primary ?? fallback;
}

function preferredVenue(primary: Paper, fallback: Paper): string {
  const conference = primary.type === 'proceedings-article' || fallback.type === 'proceedings-article';
  if (!conference) return primary.venue || fallback.venue;
  const publishers = new Set(
    [primary.publisher, fallback.publisher].filter((value): value is string => Boolean(value?.trim())),
  );
  const proceedings = [primary.venue, fallback.venue].find((venue) => venue.trim() && !publishers.has(venue));
  return proceedings || primary.venue || fallback.venue;
}

function makePaper(fields: Fields): Paper | null {
  const title = plainText(first(fields, 'title'));
  if (!title) return null;
  const authors = (fields.author ?? []).flatMap((entry) =>
    entry.split(/[;；、]|(?<=[\u3400-\u9fff])[,，](?=[\u3400-\u9fff])/).map((name) => name.trim()).filter(Boolean).map(authorName),
  );
  const year = first(fields, 'year').match(/\b(?:1\d{3}|20\d{2}|21\d{2})\b/)?.[0];
  const recordUrl = (fields.url ?? []).map(safeHttpUrl).find(Boolean) ?? null;
  const doi = (fields.doi ?? []).map(normalizeDoi).find(Boolean) ??
    (recordUrl && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(recordUrl) ? normalizeDoi(recordUrl) : null);
  const start = first(fields, 'start');
  const end = first(fields, 'end');
  const pages = first(fields, 'pages') || (start && end && start !== end ? `${start}-${end}` : start || end);
  const publisher = plainText(first(fields, 'publisher'));
  const publicationPlace = plainText(first(fields, 'place'));
  const venue = plainText(first(fields, 'journal', 'venue')) || publisher;
  return {
    id: doi ? `doi:${doi}` : `imported:${JSON.stringify([normalizeTitle(title), year ?? '', authors[0]?.displayName ?? ''])}`,
    title, authors, doi, year: year ? Number(year) : null, venue, recordUrl,
    abstract: plainText(first(fields, 'abstract')), citations: null,
    isOpenAccess: false, oaUrl: null, volume: first(fields, 'volume') || null,
    issue: first(fields, 'issue') || null, pages: pages || null, language: first(fields, 'language') || (hasCjk(title) ? 'zh' : null),
    type: referenceType(first(fields, 'type', 'databaseType')),
    publisher: publisher || null,
    publicationPlace: publicationPlace || null,
    sources: ['imported'],
  };
}

const RIS: Record<string, string> = {
  TY: 'type', TI: 'title', T1: 'title', AU: 'author', A1: 'author', PY: 'year', Y1: 'year', DA: 'year',
  JO: 'venue', JF: 'journal', T2: 'venue', JA: 'venue', J2: 'venue', VL: 'volume', IS: 'issue',
  SP: 'start', EP: 'end', DO: 'doi', UR: 'url', AB: 'abstract', N2: 'abstract', PB: 'publisher', CY: 'place', LA: 'language',
};
const ENDNOTE: Record<string, string> = {
  '0': 'type', R: 'doi', T: 'title', A: 'author', D: 'year', J: 'journal', B: 'venue', I: 'publisher', C: 'place',
  V: 'volume', N: 'issue', P: 'pages', U: 'url', X: 'abstract', G: 'language',
};
const REFWORKS: Record<string, string> = {
  RT: 'type', T1: 'title', A1: 'author', YR: 'year', JF: 'journal', T2: 'venue',
  VO: 'volume', IS: 'issue', SP: 'start', OP: 'end', DO: 'doi', UL: 'url', AB: 'abstract', PB: 'publisher', PP: 'place',
};
const NAMES: Record<string, string> = {
  'reference type': 'type', type: 'type', title: 'title', author: 'author', authors: 'author',
  journal: 'journal', 'secondary title': 'venue', 'conference name': 'venue', publisher: 'publisher',
  'place published': 'place', 'place of publication': 'place', 'publication place': 'place',
  出版地: 'place', 'place-出版地': 'place', 出版者: 'publisher', 'publisher-出版者': 'publisher',
  year: 'year', date: 'year', volume: 'volume', issue: 'issue', pages: 'pages', doi: 'doi',
  url: 'url', abstract: 'abstract', language: 'language', 'sourcedatabase-来源库': 'databaseType', 'srcdatabase-来源库': 'databaseType',
  'title-题名': 'title', 'author-作者': 'author', 'source-文献来源': 'venue', 'year-年': 'year',
  'year-年份': 'year', 'pubtime-发表时间': 'year', 'volume-卷': 'volume', 'period-期': 'issue',
  'page-页码': 'pages', 'page-页': 'pages', 'summary-摘要': 'abstract', 'doi-doi': 'doi', 'link-链接': 'url',
  题名: 'title', 标题: 'title', 作者: 'author', 刊名: 'venue', '文献来源': 'venue', 年份: 'year',
  年: 'year', 卷: 'volume', 期: 'issue', 页码: 'pages', 摘要: 'abstract', 来源库: 'databaseType', 链接: 'url', 语种: 'language',
};

export interface ImportReport {
  papers: Paper[];
  rejected: number;
}

function collect(records: Fields[]): ImportReport {
  const papers = records.map(makePaper).filter((paper): paper is Paper => paper !== null);
  return { papers, rejected: records.length - papers.length };
}

/**
 * Parses BibTeX / BibLaTeX records via @citation-js/plugin-bibtex.
 */
export function parseBibTeXReferences(text: string): ImportReport {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return { papers: [], rejected: 0 };
  try {
    const cite = createCite(trimmed);
    const rows = Array.isArray(cite.data) ? (cite.data as Record<string, unknown>[]) : [];
    const papers = rows.map(cslItemToPaper).filter((paper): paper is Paper => paper !== null);
    return { papers, rejected: Math.max(0, rows.length - papers.length) };
  } catch {
    return { papers: [], rejected: 0 };
  }
}

function looksLikeBibTeX(text: string): boolean {
  return /(?:^|\n)\s*@[A-Za-z]+\s*\{[^,\n]+,/.test(text);
}

function looksLikePureRis(text: string): boolean {
  return /(?:^|\n)\s*TY\s{1,4}-/.test(text) && /(?:^|\n)\s*ER\s*-/.test(text);
}

/**
 * Parses BibTeX (via @citation-js/plugin-bibtex), RIS (via @citation-js/plugin-ris
 * with multi-line/missing-title fidelity), EndNote Tagged, NoteExpress, RefWorks,
 * and named CNKI plain-text exports.
 */
export function parseTaggedReferences(text: string): ImportReport {
  const normalized = text.replace(/^\uFEFF/, '');
  if (looksLikeBibTeX(normalized)) {
    const bibReport = parseBibTeXReferences(normalized);
    if (bibReport.papers.length > 0 || bibReport.rejected > 0) return bibReport;
  }

  // For pure RIS, use @citation-js/plugin-ris while preserving multi-line abstracts & rejected counts.
  if (looksLikePureRis(normalized)) {
    const fallback = parseTaggedLines(normalized);
    try {
      const cite = createCite(normalized);
      const rows = Array.isArray(cite.data) ? (cite.data as Record<string, unknown>[]) : [];
      const cslPapers = rows.map(cslItemToPaper).filter((paper): paper is Paper => paper !== null);
      if (cslPapers.length === fallback.papers.length && cslPapers.length > 0) {
        // Merge multi-line abstracts and preserved venue/pages from fallback when RIS plugin truncates continuation lines.
        const merged = cslPapers.map((paper, index) => {
          const fb = fallback.papers[index];
          if (!fb) return paper;
          const type = preferredType(paper.type, fb.type);
          const publisher = paper.publisher || fb.publisher || null;
          const publicationPlace = paper.publicationPlace || fb.publicationPlace || null;
          const merged = { ...paper, type, publisher, publicationPlace };
          return {
            ...merged,
            authors: paper.authors.length > 0 ? paper.authors : fb.authors,
            abstract: fb.abstract.length > paper.abstract.length ? fb.abstract : paper.abstract,
            year: paper.year ?? fb.year,
            venue: preferredVenue(merged, fb),
            pages: paper.pages || fb.pages,
            recordUrl: paper.recordUrl || fb.recordUrl,
          };
        });
        return { papers: merged, rejected: fallback.rejected };
      }
    } catch {
      // Fall through to line-based parser when RIS contains custom/non-standard tags.
    }
    return fallback;
  }

  return parseTaggedLines(normalized);
}

function parseTaggedLines(text: string): ImportReport {
  const records: Fields[] = [];
  let fields: Fields = {};
  let continuation: string[] | undefined;
  let started = false;
  let titleTag: string | undefined;
  function flush() {
    if (started) records.push(fields);
    started = false;
    fields = {};
    continuation = undefined;
    titleTag = undefined;
  }
  for (const line of text.split(/\r\n?|\n/)) {
    if (/^\s*ER\s*-/.test(line)) {
      flush();
      continue;
    }
    const ris = line.match(/^\s*([A-Z0-9]{2})\s{1,4}-\s*(.*)$/);
    const endnote = line.match(/^\s*%([A-Z0-9])(?:\s+(.*))?$/);
    const refworks = line.match(/^\s*([A-Z][A-Z0-9])\s+(.*)$/);
    const named = line.match(/^\s*(?:\{([^}]+)\}|\(([^)]+)\)|([^:：=]{1,64}))\s*[:：=]\s*(.*)$/);
    const tag = ris?.[1] ?? endnote?.[1] ?? refworks?.[1] ?? (named?.[1] ?? named?.[2] ?? named?.[3])?.trim().toLowerCase();
    if (!tag) {
      if (line.trim() && continuation) continuation[continuation.length - 1] += ` ${line.trim()}`;
      continue;
    }
    const tags = ris ? RIS : endnote ? ENDNOTE : refworks ? REFWORKS : NAMES;
    const key = Object.hasOwn(tags, tag) ? tags[tag] : undefined;
    const value = (ris?.[2] ?? endnote?.[2] ?? refworks?.[2] ?? named?.[4] ?? '').trim();
    if (!key) {
      if (!ris && !endnote && !named && continuation) continuation[continuation.length - 1] += ` ${line.trim()}`;
      else continuation = undefined;
      continue;
    }
    if (key === 'type' || (key === 'databaseType' && fields.databaseType) ||
        (key === 'title' && titleTag && (!ris || titleTag === tag))) flush();
    if (key === 'title') titleTag ??= tag;
    continuation = fields[key] ??= [];
    continuation.push(value);
    started = true;
  }
  flush();
  return collect(records);
}

export function parseEndNoteXml(xml: string): ImportReport {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('EndNote XML 不支持外部声明。');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.querySelector('parsererror')) throw new Error('EndNote XML 结构无法解析。');
  return collect([...document.querySelectorAll('records > record')].map((record) => {
    const read = (selector: string) => [...record.querySelectorAll(selector)].map((node) => node.textContent?.trim() ?? '');
    return {
      type: [record.querySelector('ref-type')?.getAttribute('name') ?? read('ref-type')[0] ?? ''],
      title: read('titles > title'), author: read('contributors > authors > author'),
      journal: read('periodical > full-title'), venue: read('titles > secondary-title'), publisher: read('publisher'),
      place: read('pub-location'),
      year: read('dates > year'), language: read('language'),
      pages: read('pages'), volume: read('volume'), issue: read('number'), doi: read('electronic-resource-num'),
      abstract: read('abstract'), url: read('urls > related-urls > url'),
    };
  }));
}

export function decodeReferenceText(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  if (data[0] === 255 && data[1] === 254) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 254 && data[1] === 255) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('gb18030').decode(data);
  }
}
