import type { Paper } from '../types';
import { normalizeDoi } from './ids';

const TYPES: Record<string, string> = {
  dissertation: 'THES', 'book-chapter': 'CHAP', book: 'BOOK', 'proceedings-article': 'CPAPER', report: 'RPRT',
};

export function formatRis(papers: readonly Paper[]): string {
  return papers.map((paper) => {
    const lines: string[] = [];
    const add = (tag: string, raw: string | number | null | undefined) => {
      const value = String(raw ?? '').replace(/\s+/g, ' ').trim();
      if (value) lines.push(`${tag}  - ${value}`);
    };
    const type = TYPES[paper.type ?? ''] ?? 'JOUR';
    add('TY', type);
    add('TI', paper.title);
    for (const author of paper.authors) {
      add('AU', author.family && author.given ? `${author.family}, ${author.given}` : author.displayName);
    }
    add('PY', paper.year);
    const venueTag = type === 'JOUR' ? 'JF' : type === 'CHAP' || type === 'CPAPER' ? 'T2' : 'PB';
    add(venueTag, paper.venue);
    add('VL', paper.volume);
    add('IS', paper.issue);
    const pages = paper.pages?.match(/^([^-–—]+)[-–—]+([^-–—]+)$/);
    add('SP', pages?.[1] ?? paper.pages);
    add('EP', pages?.[2]);
    const doi = normalizeDoi(paper.doi);
    add('DO', doi);
    add('UR', paper.recordUrl ?? paper.oaUrl ?? (doi ? `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}` : null));
    add('LA', paper.language);
    add('AB', paper.abstract);
    return [...lines, 'ER  -', ''].join('\r\n');
  }).join('\r\n');
}
