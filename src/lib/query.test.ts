import { describe, expect, it } from 'vitest';
import { crossrefFilter, crossrefSort } from './crossref';
import { openAlexFilter, openAlexSort, pickVenue, splitAuthorDisplayName } from './openalex';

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
});
