import type { Paper } from '../types';
import { createCite, toCslItem } from './csl';
import { normalizeDoi } from './ids';
import { safeHttpUrl } from './text';

const RIS_TYPE_OVERRIDE: Record<string, string> = {
  dissertation: 'THES',
  'book-chapter': 'CHAP',
  book: 'BOOK',
  'proceedings-article': 'CPAPER',
  report: 'RPRT',
};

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

      const csl = toCslItem(paper, {
        id: paper.id,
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
      let hasVenue = false;
      let hasSp = false;

      for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trimEnd();
        if (!line) continue;
        if (line.startsWith('TY  - ')) {
          lines.push(`TY  - ${expectedType}`);
          continue;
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
        if (/^(?:JF|T2|PB|JO) {2}- /.test(line)) hasVenue = true;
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

      if (!hasVenue && paper.venue.trim()) {
        const venueTag = expectedType === 'JOUR' ? 'JF' : expectedType === 'CHAP' || expectedType === 'CPAPER' ? 'T2' : 'PB';
        lines.push(`${venueTag}  - ${paper.venue.replace(/\s+/g, ' ').trim()}`);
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
