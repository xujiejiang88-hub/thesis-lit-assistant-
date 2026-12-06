import type { ReferenceInput } from './gbt7714';
import { normalizeDoi } from './ids';
import { hasCjk, plainText, tightenCjk } from './text';

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'by',
  'for',
  'and',
  'in',
  'on',
  'with',
  'to',
  'from',
  'using',
  'via',
]);

function latinToken(value: string): string {
  const ascii = value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/['’-]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ');
  return ascii.split(' ').find((token) => /[A-Za-z]/.test(token)) ?? '';
}

function capitalize(word: string): string {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function titleWord(title: string): string {
  const words = title.split(/[^A-Za-z0-9]+/).filter((word) => word.length > 2);
  return words.find((word) => !STOPWORDS.has(word.toLowerCase())) ?? words[0] ?? '';
}

function hash36(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function authorIsChinese(author: ReferenceInput['authors'][number]): boolean {
  return hasCjk(author.displayName) || hasCjk(author.family ?? '') || hasCjk(author.given ?? '');
}

function bibAuthor(author: ReferenceInput['authors'][number]): string {
  if (authorIsChinese(author)) {
    const raw = author.displayName.trim() || `${author.family ?? ''}${author.given ?? ''}`;
    return tightenCjk(raw);
  }
  const family = (author.family ?? '').trim();
  const given = (author.given ?? '').trim();
  if (family && given) return `${family}, ${given}`;
  if (family) return family;
  const parts = author.displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0] ?? '';
  const last = parts[parts.length - 1] ?? '';
  return `${last}, ${parts.slice(0, -1).join(' ')}`;
}

function escapeBib(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

function entryType(type?: string | null): string {
  const value = (type ?? '').toLowerCase();
  if (value.includes('dissertation') || value.includes('thesis')) return 'phdthesis';
  if (value.includes('book-chapter') || value.includes('chapter')) return 'incollection';
  if (value === 'book' || value.includes('monograph')) return 'book';
  if (value.includes('proceedings') || value.includes('conference')) return 'inproceedings';
  return 'article';
}

function bibPages(pages: string): string {
  const normalized = pages.trim().replace(/\s*[–—-]\s*/g, '-');
  if (normalized.includes('--')) return normalized;
  return normalized.replace(/-/g, '--');
}

export function bibKey(input: ReferenceInput): string {
  const first = input.authors[0];
  const familySource = first?.family || first?.displayName || '';
  const family = latinToken(familySource);
  const word = capitalize(titleWord(input.title));
  const year = input.year && input.year > 0 ? String(input.year) : 'nd';
  if (family && word) return `${capitalize(family)}${year}${word}`;
  if (family) return `${capitalize(family)}${year}`;
  return `ref${year}${hash36(input.doi || input.title).slice(0, 5)}`;
}

export function formatBibTeX(input: ReferenceInput, key = bibKey(input)): string {
  const kind = entryType(input.type);
  const authors = input.authors.map(bibAuthor).filter(Boolean);
  const fields: string[] = [];
  if (authors.length > 0) fields.push(`author = {${authors.map(escapeBib).join(' and ')}}`);
  fields.push(`title = {${escapeBib(plainText(input.title) || 'Untitled')}}`);
  const venue = plainText(input.venue ?? '');
  if (venue) {
    if (kind === 'article') fields.push(`journal = {${escapeBib(venue)}}`);
    else if (kind === 'inproceedings' || kind === 'incollection') fields.push(`booktitle = {${escapeBib(venue)}}`);
    else if (kind === 'phdthesis') fields.push(`school = {${escapeBib(venue)}}`);
    else fields.push(`publisher = {${escapeBib(venue)}}`);
  }
  if (input.year && input.year > 0) fields.push(`year = {${input.year}}`);
  if (input.volume?.trim()) fields.push(`volume = {${escapeBib(input.volume.trim())}}`);
  if (input.issue?.trim()) fields.push(`number = {${escapeBib(input.issue.trim())}}`);
  if (input.pages?.trim()) fields.push(`pages = {${escapeBib(bibPages(input.pages))}}`);
  const doi = normalizeDoi(input.doi);
  if (doi) fields.push(`doi = {${escapeBib(doi)}}`);
  return `@${kind}{${key},\n${fields.map((field) => `  ${field}`).join(',\n')}\n}`;
}

export function formatBibTeXList(items: ReferenceInput[]): string {
  const used = new Set<string>();
  return items
    .map((item) => {
      const base = bibKey(item);
      let key = base;
      let suffix = 2;
      while (used.has(key)) {
        key = `${base}${suffix}`;
        suffix += 1;
      }
      used.add(key);
      return formatBibTeX(item, key);
    })
    .join('\n\n');
}
