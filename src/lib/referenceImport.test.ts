import { describe, expect, it } from 'vitest';
import { decodeReferenceText, parseTaggedReferences } from './referenceImport';
import { formatRis } from './ris';

describe('bibliographic imports', () => {
  it('parses RIS, multi-line abstracts and missing-title counts', () => {
    const report = parseTaggedReferences(`TY  - JOUR
T1  - Example title
AU  - Smith, Ada
AU  - 王小明
JF  - Journal A
VL  - 1
IS  - 2
SP  - 8
EP  - 10
DO  - https://doi.org/10.1000/ABC
PY  - 2021/03
AB  - First line
      second line
ER  -
TY  - JOUR
AU  - anonymous
ER  -`);
    expect(report.rejected).toBe(1);
    expect(report.papers[0]).toMatchObject({
      title: 'Example title', venue: 'Journal A', doi: '10.1000/abc', year: 2021,
      abstract: 'First line second line', pages: '8-10', sources: ['imported'],
      authors: [{ given: 'Ada', family: 'Smith', displayName: 'Ada Smith' }, { displayName: '王小明' }],
    });
  });

  it('maps EndNote tagged and retains the supplied type, authors and publisher', () => {
    const { papers } = parseTaggedReferences(`%0 Thesis
%T 吸收过程
%A 张三
%A 李四
%D 2020
%I 示例大学
%P 11-20
%R 10.1000/EXAMPLE
%X 摘要
%0 Journal Article
%T 第二条
%J 期刊`);
    expect(papers).toHaveLength(2);
    expect(papers[0]).toMatchObject({ type: 'dissertation', doi: '10.1000/example', venue: '示例大学', pages: '11-20' });
  });

  it('reads NoteExpress braces and parentheses, splitting Chinese author fields', () => {
    const { papers } = parseTaggedReferences(`{Reference Type}: Journal Article
{Title}: 第一篇
{Author}: 张三;李四
{Journal}: 化学示例
{Year}: 2024
{Pages}: 7-9
{Abstract}: 摘要内容
{Database Provider}: CNKI
(Reference Type): Conference Paper
(Title): 第二篇`);
    expect(papers).toHaveLength(2);
    expect(papers[0]?.authors.map((author) => author.displayName)).toEqual(['张三', '李四']);
    expect(papers[1]?.type).toBe('proceedings-article');
  });

  it('reads CNKI RefWorks and named CNKI plain-text fields', () => {
    expect(parseTaggedReferences(`RT Journal Article
T1 杂志文章
A1 钱一
JF 期刊
YR 2022
VO 55
SP 11
OP 13
UL https://kns.cnki.net/kcms/detail/example`).papers[0]).toMatchObject({
      title: '杂志文章', year: 2022, pages: '11-13', recordUrl: 'https://kns.cnki.net/kcms/detail/example',
    });
    expect(parseTaggedReferences(`SrcDatabase-来源库: 硕士
Title-题名: 新方向
Author-作者: 钱一
Source-文献来源: 学校
PubTime-发表时间: 2022-05-01
Summary-摘要: 资料`).papers[0]).toMatchObject({ title: '新方向', type: 'dissertation', year: 2022, abstract: '资料' });
  });

  it('imports BibTeX records via @citation-js/plugin-bibtex and round-trips formatBibTeX', async () => {
    const { formatBibTeX } = await import('./bibtex');
    const bib = formatBibTeX({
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
      doi: '10.1021/acsaem.5c03865',
      type: 'journal-article',
    });
    const parsed = parseTaggedReferences(bib);
    expect(parsed.rejected).toBe(0);
    expect(parsed.papers[0]).toMatchObject({
      title: 'Carbon Dioxide Capture Emulsions',
      venue: 'ACS Applied Energy Materials',
      year: 2026,
      doi: '10.1021/acsaem.5c03865',
      sources: ['imported'],
    });
  });

  it('reads a UTF-16 BOM and falls back to GB18030', () => {
    expect(decodeReferenceText(new Uint8Array([255, 254, 45, 78]).buffer)).toBe('中');
    expect(decodeReferenceText(new Uint8Array([0xd6, 0xd0]).buffer)).toBe('中');
  });
});

describe('RIS export', () => {
  it('uses real fields, escapes records onto one line, and round-trips Chinese and western names', () => {
    const { papers } = parseTaggedReferences('%0 Thesis\n%T 实验研究\n%A Smith, Ada\n%A 李四\n%I 示范大学\n%D 2021\n%P 3–8');
    const exported = formatRis(papers);
    expect(exported).toContain('TY  - THES\r\n');
    expect(exported).toContain('AU  - Smith, Ada\r\nAU  - 李四');
    expect(exported).toContain('SP  - 3\r\nEP  - 8');
    expect(exported).toContain('ER  -\r\n');
    expect(parseTaggedReferences(exported).papers[0]).toMatchObject({ venue: '示范大学', year: 2021, pages: '3-8' });
  });
});
