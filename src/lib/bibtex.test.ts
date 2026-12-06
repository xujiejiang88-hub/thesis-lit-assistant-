import { describe, expect, it } from 'vitest';
import { bibKey, formatBibTeX, formatBibTeXList } from './bibtex';
import type { ReferenceInput } from './gbt7714';

const english: ReferenceInput = {
  authors: [
    { displayName: 'Sepehr Saber', given: 'Sepehr', family: 'Saber' },
    { displayName: 'David Sinton', given: 'David', family: 'Sinton' },
  ],
  title: 'Carbon Dioxide Capture Emulsions',
  venue: 'ACS Applied Energy Materials',
  year: 2026,
  volume: '9',
  issue: '7',
  pages: '3861-3874',
  doi: 'https://doi.org/10.1021/acsaem.5c03865',
  type: 'journal-article',
};

describe('BibTeX', () => {
  it('formats an English journal article via citation-js with clean fields and OA URL', () => {
    const entry = formatBibTeX({ ...english, oaUrl: 'https://example.org/open.pdf' });
    expect(entry.startsWith('@article{Saber2026Carbon,')).toBe(true);
    expect(entry).toContain('author = {Saber, Sepehr and Sinton, David}');
    expect(entry).toMatch(/title = \{Carbon \{?Dioxide\}? \{?Capture\}? \{?Emulsions\}?\}/);
    expect(entry).toContain('journal = {ACS Applied Energy Materials}');
    expect(entry).toContain('year = {2026}');
    expect(entry).toContain('volume = {9}');
    expect(entry).toContain('number = {7}');
    expect(entry).toContain('pages = {3861--3874}');
    expect(entry).toContain('doi = {10.1021/acsaem.5c03865}');
    expect(entry).toContain('url = {https://example.org/open.pdf}');
    expect(entry).not.toContain('howpublished');
  });

  it('generates stable Better-BibTeX-like ASCII keys for European diacritics and name particles', () => {
    expect(
      bibKey({
        authors: [{ displayName: 'Jens K. Nørskov' }],
        title: 'The role of surface steps in electrocatalysis',
        year: 2019,
      }),
    ).toBe('Norskov2019Role');
    expect(
      bibKey({
        authors: [{ displayName: 'Francisco Pelayo García de Arquer' }],
        title: 'CO2 electrolysis to multicarbon products',
        year: 2020,
      }),
    ).toBe('Arquer2020CO2');
  });

  it('escapes braces and uses an ASCII key for a Chinese record', () => {
    const entry = formatBibTeX({
      authors: [{ displayName: '徐海军' }],
      title: 'Size {n} 锂离子电池正极材料的研究进展',
      venue: '化工进展',
      year: 2024,
      type: 'article',
    });
    expect(entry).toContain('author = {徐海军}');
    expect(entry).toContain('title = {Size \\{n\\} 锂离子电池正极材料的研究进展}');
    expect(bibKey({ authors: [{ displayName: '徐海军' }], title: '锂离子电池正极材料的研究进展', year: 2024 })).toMatch(
      /^ref2024[0-9a-z]+$/,
    );
  });

  it('suffixes duplicate keys in a list', () => {
    const list = formatBibTeXList([english, { ...english, doi: '10.1000/other' }]);
    expect(list).toContain('@article{Saber2026Carbon,');
    expect(list).toContain('@article{Saber2026Carbon2,');
  });
});
