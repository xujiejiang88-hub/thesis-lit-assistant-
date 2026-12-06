import { normalizeDoi } from './ids';
import { hasCjk, plainText, tightenCjk } from './text';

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
  language?: string | null;
  type?: string | null;
}

function referenceIsChinese(input: ReferenceInput): boolean {
  const language = (input.language ?? '').toLowerCase();
  if (language.startsWith('zh')) return true;
  return hasCjk(input.title);
}

function authorIsChinese(author: CslAuthor): boolean {
  return hasCjk(author.displayName) || hasCjk(author.family ?? '') || hasCjk(author.given ?? '');
}

function displayOf(author: CslAuthor): string {
  if (author.displayName.trim()) return author.displayName.trim();
  return `${author.family ?? ''}${author.given ?? ''}`.trim();
}

function formatWesternName(author: CslAuthor): string {
  let family = (author.family ?? '').trim();
  let given = (author.given ?? '').trim();
  if (!family) {
    const parts = author.displayName.replace(/\./g, ' ').split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    const last = parts[parts.length - 1] ?? '';
    if (parts.length === 1) return last.toUpperCase();
    family = last;
    given = parts.slice(0, -1).join(' ');
  }
  const initials = given
    .replace(/\./g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase())
    .filter(Boolean)
    .join(' ');
  const familyText = family.replace(/\./g, '').toUpperCase();
  return initials ? `${familyText} ${initials}` : familyText;
}

function formatOne(author: CslAuthor): string {
  if (authorIsChinese(author)) return tightenCjk(displayOf(author));
  return formatWesternName(author);
}

function formatAuthors(authors: CslAuthor[], chineseReference: boolean): string {
  const names = authors.map(formatOne).filter((name) => name.length > 0);
  if (names.length === 0) return chineseReference ? '佚名' : 'ANON';
  if (names.length <= 3) return names.join(', ');
  const suffix = chineseReference ? '等' : 'et al.';
  return `${names.slice(0, 3).join(', ')}, ${suffix}`;
}

function typeMarker(type?: string | null): string {
  const value = (type ?? '').toLowerCase();
  if (value.includes('dissertation') || value.includes('thesis')) return 'D';
  if (value.includes('book-chapter') || value === 'book' || value.includes('monograph')) return 'M';
  if (value.includes('proceedings') || value.includes('conference-paper')) return 'C';
  return 'J';
}

function volumeIssue(volume?: string | null, issue?: string | null): string {
  const vol = volume?.trim() ?? '';
  const iss = issue?.trim() ?? '';
  if (vol && iss) return `${vol}(${iss})`;
  if (vol) return vol;
  if (iss) return `(${iss})`;
  return '';
}

function normalizePages(pages?: string | null): string {
  if (!pages) return '';
  return pages.trim().replace(/\s*[–—-]\s*/g, '-');
}

/**
 * GB/T 7714-2015 journal reference.
 * Western personal names are family name in capitals plus initials, with the abbreviation dots omitted.
 * More than three authors keep the first three, then "等" for a Chinese reference or "et al." for any other.
 */
export function formatGbt7714(input: ReferenceInput): string {
  const chinese = referenceIsChinese(input);
  const authors = formatAuthors(input.authors, chinese);
  const title = plainText(input.title) || (chinese ? '无题名' : 'Untitled');
  const marker = typeMarker(input.type);
  const head = `${authors}${authors.endsWith('.') ? ' ' : '. '}${title}[${marker}]`;
  const venue = plainText(input.venue ?? '');
  const year = input.year && input.year > 0 ? String(input.year) : '';
  const vol = volumeIssue(input.volume, input.issue);
  const pages = normalizePages(input.pages);
  let published = '';
  if (year && vol && pages) published = `${year}, ${vol}: ${pages}`;
  else if (year && vol) published = `${year}, ${vol}`;
  else if (year && pages) published = `${year}: ${pages}`;
  else if (year) published = year;
  else if (vol && pages) published = `${vol}: ${pages}`;
  else if (vol) published = vol;
  else if (pages) published = pages;

  const tail = [venue, published].filter((part) => part.length > 0);
  let result = tail.length > 0 ? `${head}. ${tail.join(', ')}.` : `${head}.`;
  const doi = normalizeDoi(input.doi);
  if (doi) result += ` DOI:${doi}.`;
  return result;
}

export function formatGbtList(items: ReferenceInput[]): string {
  return items.map((item, index) => `[${index + 1}] ${formatGbt7714(item)}`).join('\n');
}
