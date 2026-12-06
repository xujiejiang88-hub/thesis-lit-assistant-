import { describe, expect, it } from 'vitest';
import { dedupePapers } from './dedupe';
import { normalizeDoi, normalizeTitle } from './ids';
import { mergePapers } from './search';
import type { Paper } from '../types';

interface Row {
  doi: string | null;
  title: string;
  marker: string;
}

function mergeRows(left: Row, right: Row): Row {
  return {
    doi: normalizeDoi(left.doi) ?? normalizeDoi(right.doi),
    title: left.title || right.title,
    marker: `${left.marker}+${right.marker}`,
  };
}

function paper(partial: Partial<Paper> & Pick<Paper, 'id' | 'title'>): Paper {
  return {
    doi: null,
    authors: [],
    year: 2020,
    venue: '',
    citations: null,
    abstract: '',
    isOpenAccess: false,
    oaUrl: null,
    volume: null,
    issue: null,
    pages: null,
    language: null,
    type: 'article',
    sources: [],
    ...partial,
  };
}

describe('DOI de-duplication', () => {
  it('normalizes DOI URLs and rejects non-DOIs', () => {
    expect(normalizeDoi('https://dx.doi.org/10.1000/XYZ.')).toBe('10.1000/xyz');
    expect(normalizeDoi('doi:10.1000/AbC')).toBe('10.1000/abc');
    expect(normalizeDoi('not-a-doi')).toBeNull();
    expect(normalizeTitle('Hello, World!')).toBe('hello world');
  });

  it('merges records that share a DOI or a normalized title', () => {
    const merged = dedupePapers(
      [
        { doi: 'https://doi.org/10.1000/ABC', title: 'Hello World', marker: '1' },
        { doi: null, title: 'hello, world!', marker: '2' },
        { doi: '10.1000/abc', title: 'Different title', marker: '3' },
        { doi: '10.2000/other', title: 'Other paper', marker: '4' },
      ],
      mergeRows,
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]?.marker).toBe('1+2+3');
    expect(merged[0]?.doi).toBe('10.1000/abc');
    expect(merged[1]?.marker).toBe('4');
  });

  it('does not merge blank titles that have no DOI', () => {
    const merged = dedupePapers(
      [
        { doi: null, title: '   ', marker: 'a' },
        { doi: null, title: '', marker: 'b' },
      ],
      mergeRows,
    );
    expect(merged).toHaveLength(2);
  });

  it('keeps the richer metadata when real papers share a DOI', () => {
    const merged = dedupePapers(
      [
        paper({
          id: 'openalex:W1',
          title: 'Amine absorption',
          doi: 'https://doi.org/10.1000/ABC',
          abstract: '',
          citations: 4,
          sources: ['openalex'],
          isOpenAccess: true,
          oaUrl: 'https://example.org/oa.pdf',
          authors: [{ displayName: 'Ada Lovelace', given: null, family: null }],
        }),
        paper({
          id: 'crossref:1',
          title: 'Amine absorption',
          doi: '10.1000/abc',
          abstract: 'A short abstract about capture.',
          citations: 9,
          sources: ['crossref'],
          authors: [{ displayName: 'Ada Lovelace', given: 'Ada', family: 'Lovelace' }],
        }),
      ],
      mergePapers,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.doi).toBe('10.1000/abc');
    expect(merged[0]?.id).toBe('doi:10.1000/abc');
    expect(merged[0]?.abstract).toContain('capture');
    expect(merged[0]?.citations).toBe(9);
    expect(merged[0]?.sources).toEqual(['openalex', 'crossref']);
    expect(merged[0]?.isOpenAccess).toBe(true);
    expect(merged[0]?.oaUrl).toBe('https://example.org/oa.pdf');
    expect(merged[0]?.authors[0]?.family).toBe('Lovelace');
  });
});
