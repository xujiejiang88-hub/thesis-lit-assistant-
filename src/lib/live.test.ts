import { describe, expect, it } from 'vitest';
import { formatGbt7714 } from './gbt7714';
import { searchPapers } from './search';

const live = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.LIVE_API === '1';

describe.skipIf(!live)('live literature APIs', () => {
  it('returns de-duplicated papers from OpenAlex and Crossref', async () => {
    const report = await searchPapers({
      query: 'amine absorption CO2 capture',
      yearFrom: 2019,
      yearTo: 2026,
      minCitations: 1,
      oaOnly: false,
      sort: 'citations',
      page: 1,
      perPage: 5,
      mailto: 'thesis-lit-assistant@example.com',
      sources: { openalex: true, crossref: true, semanticscholar: false },
    });
    expect(report.papers.length).toBeGreaterThan(0);
    expect(report.fetched.openalex).not.toBeNull();
    expect(report.fetched.crossref).not.toBeNull();
    const dois = report.papers.map((paper) => paper.doi).filter((doi): doi is string => Boolean(doi));
    expect(new Set(dois).size).toBe(dois.length);
    const article = report.papers.find((paper) => (paper.type ?? '').includes('article') || paper.type === 'review');
    if (article) expect(formatGbt7714(article)).toContain('[J]');
    expect(report.papers.some((paper) => paper.abstract.length > 40 || paper.doi)).toBe(true);
  }, 40000);

  it('handles Semantic Scholar without failing the other sources', async () => {
    const report = await searchPapers({
      query: 'lithium ion cathode',
      yearFrom: 2020,
      yearTo: 2026,
      minCitations: 0,
      oaOnly: false,
      sort: 'relevance',
      page: 1,
      perPage: 3,
      mailto: '',
      sources: { openalex: false, crossref: false, semanticscholar: true },
    });
    const warned = report.warnings.some((warning) => warning.includes('Semantic Scholar'));
    expect(report.papers.length > 0 || warned).toBe(true);
  }, 30000);
});
