import { describe, expect, it } from 'vitest';
import type { Paper } from '../types';
import { cnkiSearchUrl, doiUrl, googleScholarSearchUrl, paperLandingUrl } from './externalLinks';
import { filterAndSortPapers } from './search';

const samplePapers: Paper[] = [
  {
    id: 'p1',
    doi: '10.1000/a',
    title: 'Copper catalyst for CO2 reduction',
    authors: [{ displayName: 'Alice Zhang', given: 'Alice', family: 'Zhang' }],
    year: 2021,
    venue: 'Journal A',
    citations: 120,
    abstract: 'High selectivity toward ethylene.',
    isOpenAccess: true,
    oaUrl: 'https://oa.example.org/p1',
    pdfUrl: 'https://oa.example.org/p1.pdf',
    recordUrl: 'https://publisher.example.org/p1',
    volume: null,
    issue: null,
    pages: null,
    language: 'en',
    type: 'journal-article',
    sources: ['openalex'],
  },
  {
    id: 'p2',
    doi: '10.1000/b',
    title: 'Amine absorption for carbon capture',
    authors: [{ displayName: 'Bob Li', given: 'Bob', family: 'Li' }],
    year: 2024,
    venue: 'Journal B',
    citations: 15,
    abstract: 'Low regeneration energy.',
    isOpenAccess: false,
    oaUrl: null,
    pdfUrl: null,
    recordUrl: 'https://doi.org/10.1000/b',
    volume: null,
    issue: null,
    pages: null,
    language: 'en',
    type: 'journal-article',
    sources: ['crossref'],
  },
  {
    id: 'p3',
    doi: null,
    title: '铜基电催化还原综述',
    authors: [{ displayName: '王明', given: null, family: null }],
    year: 2019,
    venue: '化工学报',
    citations: 350,
    abstract: '综述铜基催化剂表面调控。',
    isOpenAccess: false,
    oaUrl: null,
    pdfUrl: null,
    recordUrl: null,
    volume: null,
    issue: null,
    pages: null,
    language: 'zh',
    type: 'journal-article',
    sources: ['imported'],
  },
];

describe('external search links and post-search sort/filter', () => {
  it('builds safe Google Scholar, CNKI, DOI, and distinct landing page links', () => {
    expect(googleScholarSearchUrl('CO2 还原 铜基')).toBe(
      'https://scholar.google.com/scholar?q=CO2%20%E8%BF%98%E5%8E%9F%20%E9%93%9C%E5%9F%BA',
    );
    expect(cnkiSearchUrl('铜基催化剂')).toContain('https://kns.cnki.net/');
    expect(cnkiSearchUrl('铜基催化剂')).toContain(encodeURIComponent('铜基催化剂'));
    expect(doiUrl('10.1000/a')).toBe('https://doi.org/10.1000/a');
    expect(paperLandingUrl(samplePapers[0]!)).toBe('https://publisher.example.org/p1');
    // Identical to DOI link -> suppressed to avoid duplicate links.
    expect(paperLandingUrl(samplePapers[1]!)).toBeNull();
  });

  it('sorts by relevance, year new->old, year old->new, and citation count, and filters cleanly', () => {
    const base = { oaOnly: false, source: 'all' as const, minCitations: 0, text: '' };
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'relevance' }).map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'year' }).map((p) => p.id)).toEqual(['p2', 'p1', 'p3']);
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'year_asc' }).map((p) => p.id)).toEqual(['p3', 'p1', 'p2']);
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'citations' }).map((p) => p.id)).toEqual(['p3', 'p1', 'p2']);

    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'relevance', oaOnly: true }).map((p) => p.id)).toEqual(['p1']);
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'relevance', source: 'imported' }).map((p) => p.id)).toEqual(['p3']);
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'relevance', minCitations: 100 }).map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(filterAndSortPapers(samplePapers, { ...base, sort: 'relevance', text: 'ethylene' }).map((p) => p.id)).toEqual(['p1']);
  });
});
