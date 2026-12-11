import { describe, expect, it } from 'vitest';
import { formatGbt7714, formatGbtList } from './gbt7714';

describe('GB/T 7714-2015', () => {
  it('formats a Chinese journal article', () => {
    expect(
      formatGbt7714({
        authors: [{ displayName: '袁庆龙' }, { displayName: '候文义' }],
        title: 'Ni-P合金镀层组织形貌及显微硬度研究',
        venue: '太原理工大学学报',
        year: 2001,
        volume: '32',
        issue: '1',
        pages: '51-53',
        language: 'zh',
        type: 'journal-article',
      }),
    ).toBe('袁庆龙, 候文义. Ni-P合金镀层组织形貌及显微硬度研究[J]. 太原理工大学学报, 2001, 32(1): 51-53.');
  });

  it('uses 等 after three Chinese authors', () => {
    expect(
      formatGbt7714({
        authors: [
          { displayName: '张三' },
          { displayName: '李四' },
          { displayName: '王五' },
          { displayName: '赵六' },
        ],
        title: '锂离子电池正极材料改性进展',
        venue: '化工进展',
        year: 2024,
        volume: '43',
        issue: '2',
        pages: '10-18',
        type: 'article',
      }),
    ).toBe('张三, 李四, 王五, 等. 锂离子电池正极材料改性进展[J]. 化工进展, 2024, 43(2): 10-18.');
  });

  it('formats Western names and stops at et al. after three authors', () => {
    const authors = [
      { displayName: 'John Smith', given: 'John', family: 'Smith' },
      { displayName: 'Anne Doe', given: 'Anne', family: 'Doe' },
      { displayName: 'Bo Lee', given: 'Bo', family: 'Lee' },
      { displayName: 'Cara Ng', given: 'Cara', family: 'Ng' },
    ];
    expect(
      formatGbt7714({
        authors,
        title: 'Carbon isotope evidence',
        venue: 'Nature',
        year: 1992,
        volume: '359',
        issue: '6396',
        pages: '605-609',
        type: 'journal-article',
      }),
    ).toBe('SMITH J, DOE A, LEE B, et al. Carbon isotope evidence[J]. Nature, 1992, 359(6396): 605-609.');
  });

  it('does not add et al. for exactly three authors and appends a DOI with [J/OL]', () => {
    expect(
      formatGbt7714({
        authors: [
          { displayName: 'John Smith', given: 'John', family: 'Smith' },
          { displayName: 'Anne Doe', given: 'Anne', family: 'Doe' },
          { displayName: 'Bo Lee', given: 'Bo', family: 'Lee' },
        ],
        title: 'Title',
        venue: 'Nature',
        year: 2020,
        doi: 'https://doi.org/10.1038/s41586-020-0001-1.',
        type: 'journal-article',
      }),
    ).toBe('SMITH J, DOE A, LEE B. Title[J/OL]. Nature, 2020. DOI:10.1038/s41586-020-0001-1.');
  });

  it('does not append an open-access URL to a DOI journal article', () => {
    expect(
      formatGbt7714({
        authors: [
          { displayName: 'John Smith', given: 'John', family: 'Smith' },
          { displayName: 'Anne Doe', given: 'Anne', family: 'Doe' },
          { displayName: 'Bo Lee', given: 'Bo', family: 'Lee' },
        ],
        title: 'Title',
        venue: 'Nature',
        year: 2020,
        doi: '10.1038/s41586-020-0001-1',
        oaUrl: 'https://example.org/open.pdf',
        pdfUrl: 'https://example.org/open.pdf',
        type: 'journal-article',
      }),
    ).toBe('SMITH J, DOE A, LEE B. Title[J/OL]. Nature, 2020. DOI:10.1038/s41586-020-0001-1.');
  });

  it('builds initials from a display name and keeps a Chinese author on an English paper', () => {
    expect(
      formatGbt7714({
        authors: [{ displayName: 'Alexandros Ch. Lazanas' }],
        title: 'Electrochemical impedance',
        venue: 'Nature',
        year: 2023,
        volume: '3',
        issue: '3',
        pages: '162-193',
      }),
    ).toBe('LAZANAS A Ch. Electrochemical impedance[J]. Nature, 2023, 3(3): 162-193.');

    expect(
      formatGbt7714({
        authors: [
          { displayName: '徐海军' },
          { displayName: 'John Smith', given: 'John', family: 'Smith' },
          { displayName: 'Anne Doe', given: 'Anne', family: 'Doe' },
          { displayName: 'Bob Lee', given: 'Bob', family: 'Lee' },
        ],
        title: 'English title',
        venue: 'Nature',
        year: 2020,
        type: 'article',
      }),
    ).toBe('徐海军, SMITH J, DOE A, et al. English title[J]. Nature, 2020.');
  });

  it('formats monographs via vendored CSL and numbers a bilingual list', () => {
    const single = formatGbt7714({
      authors: [{ displayName: 'John Smith', given: 'John', family: 'Smith' }],
      title: '<i>CO2</i> capture',
      year: 2020,
      volume: '10',
      issue: '2',
      pages: '1 - 5',
      type: 'book',
    });
    expect(single).toBe('SMITH J. CO2 capture: Vol. 10[M]. 2020: 1-5.');
    expect(
      formatGbtList([
        { authors: [{ displayName: '张三' }], title: '题名', year: 2024, language: 'zh' },
        {
          authors: [
            { displayName: 'John Smith', given: 'John', family: 'Smith' },
            { displayName: 'Anne Doe', given: 'Anne', family: 'Doe' },
            { displayName: 'Bo Lee', given: 'Bo', family: 'Lee' },
            { displayName: 'Cara Ng', given: 'Cara', family: 'Ng' },
          ],
          title: 'English study',
          venue: 'Science',
          year: 2025,
          language: 'en',
        },
      ]),
    ).toBe('[1] 张三. 题名[J]. 2024.\n[2] SMITH J, DOE A, LEE B, et al. English study[J]. Science, 2025.');
  });
});
