import type { AuthorName, Paper } from '../types';
import { createCite, toCslItem } from './csl';
import { normalizeDoi } from './ids';
import { hasCjk, safeHttpUrl } from './text';

const RIS_TYPE_OVERRIDE: Record<string, string> = {
  dissertation: 'THES',
  'book-chapter': 'CHAP',
  book: 'BOOK',
  'proceedings-article': 'CPAPER',
  report: 'RPRT',
  electronic: 'ELEC',
  standard: 'STAND',
  patent: 'PAT',
  newspaper: 'NEWS',
};

/** citation-js slices RIS IDs and breaks on commas, quotes, and brackets. */
function risRecordId(id: string): string | null {
  const trimmed = id.trim();
  if (!trimmed || /[,[\]"']/.test(trimmed)) return null;
  return trimmed;
}

function risAuthor(author: AuthorName): string {
  const family = author.family?.trim() ?? '';
  const given = author.given?.trim() ?? '';
  if (family && given && !hasCjk(`${family}${given}`)) return `${family}, ${given}`;
  return author.displayName.replace(/\s+/g, ' ').trim();
}

function hasTag(lines: readonly string[], tag: string): boolean {
  return lines.some((line) => line.startsWith(`${tag}  - `));
}

function addTag(lines: string[], tag: string, value: string | number | null | undefined): void {
  const text = value == null ? '' : String(value).replace(/\s+/g, ' ').trim();
  if (!text || hasTag(lines, tag)) return;
  lines.push(`${tag}  - ${text}`);
}

/**
 * Formats papers into standard RIS using @citation-js/plugin-ris, normalized
 * with CRLF endings, split SP/EP page tags, and legal OA / record URLs for
 * reliable round-trip import in Zotero, EndNote, and NoteExpress.
 */
export function formatRis(papers: readonly Paper[]): string {
  return papers
    .map((paper) => {
      const doi = normalizeDoi(paper.doi);
      const bestUrl =
        safeHttpUrl(paper.pdfUrl) ??
        safeHttpUrl(paper.oaUrl) ??
        safeHttpUrl(paper.recordUrl) ??
        (doi ? `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}` : null);

      const recordId = risRecordId(paper.id);
      const csl = toCslItem(paper, {
        ...(recordId ? { id: recordId } : {}),
        includeUrl: true,
        includeAbstract: true,
      });
      if (bestUrl) csl.URL = bestUrl;

      const cite = createCite([csl]);
      const raw = (cite.format('ris') as string).trim();
      const expectedType = RIS_TYPE_OVERRIDE[paper.type ?? ''] ?? 'JOUR';
      const lines: string[] = [];
      let hasUr = false;
      let hasDo = false;
      let hasAb = false;
      let hasSp = false;

      for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trimEnd();
        if (!line) continue;
        if (line.startsWith('TY  - ')) {
          lines.push(`TY  - ${expectedType}`);
          continue;
        }
        if (line.startsWith('ID  - ')) {
          if (!recordId || /[,[\]"']/.test(line.slice(6))) continue;
        }
        if (line.startsWith('SP  - ')) {
          hasSp = true;
          const val = line.slice(6).trim();
          const range = val.match(/^([^-–—]+)[-–—]+([^-–—]+)$/);
          if (range?.[1] && range[2]) {
            lines.push(`SP  - ${range[1].trim()}`);
            lines.push(`EP  - ${range[2].trim()}`);
            continue;
          }
        }
        if (line.startsWith('UR  - ')) hasUr = true;
        if (line.startsWith('DO  - ')) hasDo = true;
        if (line.startsWith('AB  - ')) hasAb = true;
        if (line.startsWith('ER  -')) continue;
        lines.push(line);
      }

      if (!hasSp && paper.pages?.trim()) {
        const val = paper.pages.trim();
        const range = val.match(/^([^-–—]+)[-–—]+([^-–—]+)$/);
        if (range?.[1] && range[2]) {
          lines.push(`SP  - ${range[1].trim()}`);
          lines.push(`EP  - ${range[2].trim()}`);
        } else {
          lines.push(`SP  - ${val}`);
        }
      }

      if (paper.year && paper.year > 0 && !hasTag(lines, 'PY') && !hasTag(lines, 'Y1')) {
        addTag(lines, 'PY', paper.year);
      }
      addTag(lines, 'CY', paper.publicationPlace);
      if (!hasTag(lines, 'AU') && !hasTag(lines, 'A1')) {
        for (const author of paper.authors) {
          const name = risAuthor(author);
          if (name) lines.push(`AU  - ${name}`);
        }
      }
      if (expectedType === 'JOUR' || expectedType === 'NEWS') {
        if (!hasTag(lines, 'T2') && !hasTag(lines, 'JF') && !hasTag(lines, 'JO')) addTag(lines, 'JF', paper.venue);
      } else if (expectedType === 'CHAP' || expectedType === 'CPAPER') {
        if (!hasTag(lines, 'T2') && !hasTag(lines, 'BT')) addTag(lines, 'T2', paper.venue);
        addTag(lines, 'PB', paper.publisher);
      } else if (expectedType === 'BOOK' || expectedType === 'THES' || expectedType === 'RPRT' || expectedType === 'STAND') {
        addTag(lines, 'PB', paper.publisher || paper.venue);
      } else {
        addTag(lines, 'PB', paper.publisher);
      }
      if (!hasDo && doi) lines.push(`DO  - ${doi}`);
      if (!hasUr && bestUrl) lines.push(`UR  - ${bestUrl}`);
      if (!hasAb && paper.abstract.trim()) {
        lines.push(`AB  - ${paper.abstract.replace(/\s+/g, ' ').trim()}`);
      }
      return [...lines, 'ER  -', ''].join('\r\n');
    })
    .join('\r\n');
}
