import { describe, expect, it } from 'vitest';
import { crossrefFilter, crossrefSort } from './crossref';
import {
  buildOpenAlexDoiBatchUrl,
  buildOpenAlexUrl,
  normalizeOpenAlexQuery,
  openAlexFilter,
  openAlexSort,
  parseOpenAlexBody,
  pickVenue,
  splitAuthorDisplayName,
} from './openalex';
import { buildSemanticScholarUrl } from './semanticscholar';

describe('literature query filters', () => {
  it('encodes an inclusive citation minimum as an OpenAlex greater-than filter', () => {
    expect(openAlexFilter({ yearFrom: 2018, yearTo: 2026, minCitations: 10, oaOnly: true })).toBe(
      'publication_year:2018-2026,cited_by_count:>9,is_oa:true',
    );
    expect(openAlexFilter({ yearFrom: 2018, yearTo: 2026, minCitations: 0, oaOnly: false })).toBe(
      'publication_year:2018-2026',
    );
    expect(openAlexSort('relevance')).toBe('relevance_score:desc');
    expect(openAlexSort('citations')).toBe('cited_by_count:desc');
  });

  it('splits spaced Chinese author strings and prefers a journal title over a repository', () => {
    expect(splitAuthorDisplayName('郑双双 刘艳侠 马立彬')).toEqual(['郑双双', '刘艳侠', '马立彬']);
    expect(splitAuthorDisplayName('John Smith')).toEqual(['John Smith']);
    expect(
      pickVenue(
        { source: { type: 'repository', display_name: 'Institute of Process Engineering, CAS Institutional Repository' } },
        [{ source: { type: 'journal', display_name: 'Guocheng gongcheng xuebao' }, raw_source_name: '过程工程学报' }],
      ),
    ).toBe('过程工程学报');
  });

  it('builds a Crossref date filter', () => {
    expect(crossrefFilter(2018, 2026)).toBe('from-pub-date:2018-01-01,until-pub-date:2026-12-31');
    expect(crossrefSort('year')).toBe('published');
  });

  it('uses OpenAlex best_oa_location, batch DOI filter, and query normalization', () => {
    expect(normalizeOpenAlexQuery('  “CO2”   reduction  ')).toBe('CO2 reduction');
    const url = buildOpenAlexUrl({
      query: 'CO2 reduction',
      yearFrom: 2020,
      yearTo: 2025,
      minCitations: 5,
      oaOnly: true,
      sort: 'relevance',
      page: 1,
      perPage: 10,
      mailto: 'student@example.edu',
      sources: { openalex: true, crossref: false, semanticscholar: false },
    });
    expect(url).toContain('best_oa_location');
    expect(url).toContain('mailto=student%40example.edu');
    const batch = buildOpenAlexDoiBatchUrl(['https://doi.org/10.1000/a', '10.1000/b'], 'student@example.edu');
    expect(batch).toContain('doi%3Ahttps%3A%2F%2Fdoi.org%2F10.1000%2Fa%7Chttps%3A%2F%2Fdoi.org%2F10.1000%2Fb');
    const papers = parseOpenAlexBody(JSON.stringify({
      results: [{
        id: 'https://openalex.org/W1',
        doi: 'https://doi.org/10.1000/oa1',
        display_name: 'Open Catalyst Study',
        publication_year: 2024,
        open_access: { is_oa: true, oa_url: 'https://repo.example.org/landing' },
        best_oa_location: {
          is_oa: true,
          pdf_url: 'https://repo.example.org/paper.pdf',
          landing_page_url: 'https://repo.example.org/record',
        },
        authorships: [{ author: { display_name: 'Ada Lovelace' } }],
      }],
    }));
    expect(papers[0]).toMatchObject({
      isOpenAccess: true,
      pdfUrl: 'https://repo.example.org/paper.pdf',
      oaUrl: 'https://repo.example.org/record',
    });
  });

  it('passes openAccessPdf and minCitationCount filters to Semantic Scholar', () => {
    const s2 = buildSemanticScholarUrl({
      query: 'copper electrocatalyst',
      yearFrom: 2020,
      yearTo: 2026,
      minCitations: 25,
      oaOnly: true,
      sort: 'relevance',
      page: 2,
      perPage: 10,
      mailto: '',
      sources: { openalex: false, crossref: false, semanticscholar: true },
    });
    expect(s2).toContain('minCitationCount=25');
    expect(s2).toContain('openAccessPdf=');
    expect(s2).toContain('offset=10');
    expect(s2).toContain('journal');
  });
});
