import { createCite, parseWesternAuthor, toCslItem, toCslType, type ReferenceInput } from './csl';
import { safeHttpUrl } from './text';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'by', 'for', 'and', 'in', 'on', 'with', 'to', 'from',
  'at', 'as', 'into', 'onto', 'over', 'under', 'via', 'using', 'based', 'about',
  'between', 'through', 'without', 'within', 'during', 'before', 'after', 'or', 'nor',
]);

const SPECIAL_LATIN_MAP: Record<string, string> = {
  ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', ß: 'ss', æ: 'ae', Æ: 'Ae', œ: 'oe', Œ: 'Oe',
  đ: 'd', Đ: 'D', ð: 'd', Ð: 'D', þ: 'th', Þ: 'Th',
};

function foldAscii(value: string): string {
  return value
    .replace(/[øØłŁßæÆœŒđĐðÐþÞ]/g, (ch) => SPECIAL_LATIN_MAP[ch] ?? ch)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '');
}

function latinToken(value: string): string {
  const ascii = foldAscii(value)
    .replace(/['’-]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim();
  const tokens = ascii.split(/\s+/).filter((token) => /[A-Za-z]/.test(token));
  if (tokens.length === 0) return '';
  return tokens[tokens.length - 1] ?? '';
}

function capitalize(word: string): string {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function titleWord(title: string): string {
  const words = foldAscii(title)
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word.length > 2 && /[A-Za-z]/.test(word));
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

/**
 * Generates a stable, deterministic Better-BibTeX-inspired citation key
 * (`AuthorYearShorttitle`, ASCII-only, handling European diacritics & name particles,
 * with deterministic FNV-1a fallback for non-Latin records).
 */
export function bibKey(input: ReferenceInput): string {
  const first = input.authors[0];
  const parsed = first ? parseWesternAuthor(first) : { family: '', given: '' };
  const familySource = parsed.family || first?.displayName || '';
  const family = latinToken(familySource);
  const word = capitalize(titleWord(input.title));
  const year = input.year && input.year > 0 ? String(Math.round(input.year)) : 'nd';
  if (family && word) return `${capitalize(family)}${year}${word}`;
  if (family) return `${capitalize(family)}${year}`;
  return `ref${year}${hash36(input.doi || input.title).slice(0, 5)}`;
}

function escapeLiteralBraces(value: string): string {
  return value.replace(/(?<!\\)\{/g, '\\{').replace(/(?<!\\)\}/g, '\\}');
}

function cleanBibEntry(raw: string, hasRawBracesInTitle: boolean): string {
  const lines = raw
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) return '';

  const hasUrl = lines.some((line) => /^\s*url\s*=/i.test(line));
  const cleanedLines: string[] = [];

  for (const line of lines) {
    // Better-BibTeX hygiene: drop redundant howpublished duplicating url.
    if (hasUrl && /^\s*howpublished\s*=/i.test(line)) continue;

    let normalized = line.replace(/^\t/, '  ');

    // Clean unnecessary inner braces around CJK/literal authors emitted by citation-js.
    if (/^\s*author\s*=\s*\{/.test(normalized)) {
      const authorMatch = normalized.match(/^(\s*author\s*=\s*\{)(.*)(\},?)$/);
      if (authorMatch?.[1] && authorMatch[2] !== undefined && authorMatch[3]) {
        const inner = authorMatch[2].replace(/\{([\u3400-\u9fff·\s]+)\}/g, '$1');
        normalized = `${authorMatch[1]}${inner}${authorMatch[3]}`;
      }
    }

    // Preserve literal braces inside titles as escaped LaTeX braces when present in source text.
    if (hasRawBracesInTitle && /^\s*title\s*=\s*\{/.test(normalized)) {
      const match = normalized.match(/^(\s*title\s*=\s*\{)(.*)(\},?)$/);
      if (match?.[1] && match[2] !== undefined && match[3]) {
        normalized = `${match[1]}${escapeLiteralBraces(match[2])}${match[3]}`;
      }
    }

    cleanedLines.push(normalized);
  }

  // Remove trailing comma on the last field line for clean BibTeX formatting.
  if (cleanedLines.length >= 2) {
    const lastFieldIdx = cleanedLines.length - 2;
    const lastField = cleanedLines[lastFieldIdx];
    if (lastField && lastField.endsWith(',')) {
      cleanedLines[lastFieldIdx] = lastField.slice(0, -1);
    }
  }

  return cleanedLines.join('\n');
}

const BIB_ENTRY_TYPE: Record<string, string> = {
  electronic: 'online',
  webpage: 'online',
  standard: 'standard',
  patent: 'patent',
};

function withBibEntryType(entry: string, type: string | null | undefined): string {
  const mapped = BIB_ENTRY_TYPE[(type ?? '').toLowerCase().trim()];
  if (!mapped) return entry;
  return entry.replace(/^@[A-Za-z]+\{/, `@${mapped}{`);
}

function ensureBibField(entry: string, field: string, value: string | null | undefined): string {
  const text = value?.trim();
  if (!text || !entry || new RegExp(`(?:^|\\n)\\s*${field}\\s*=`, 'i').test(entry)) return entry;
  const lines = entry.split('\n');
  let close = lines.length - 1;
  while (close >= 0 && lines[close]?.trim() === '') close -= 1;
  if (close < 1 || lines[close]?.trim() !== '}') return entry;
  const previous = lines[close - 1];
  if (previous && !previous.trim().endsWith(',')) lines[close - 1] = `${previous},`;
  const escaped = text.replace(/\\/g, '\\\\').replace(/[{}]/g, (ch) => `\\${ch}`);
  lines.splice(close, 0, `  ${field} = {${escaped}}`);
  return lines.join('\n');
}

/**
 * Formats a single BibTeX entry via @citation-js/plugin-bibtex with
 * Better-BibTeX-style stable keys and cleaned fields (including legal OA URL when present).
 */
export function formatBibTeX(input: ReferenceInput, key = bibKey(input)): string {
  const includeUrl = Boolean(safeHttpUrl(input.pdfUrl) || safeHttpUrl(input.oaUrl));
  const csl = toCslItem(input, { id: key, citationKey: key, includeUrl });
  const cite = createCite([csl]);
  const raw = cite.format('bibtex') as string;
  let entry = withBibEntryType(cleanBibEntry(raw, /[{}]/.test(input.title)), input.type);
  if (toCslType(input.type) === 'paper-conference') {
    entry = ensureBibField(entry, 'publisher', input.publisher);
  }
  return entry;
}

export function formatBibTeXList(items: readonly ReferenceInput[]): string {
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
