import { describe, expect, it } from 'vitest';
import { formatBibTeX } from './bibtex';
import { formatGbt7714 } from './gbt7714';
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

const CONF_RIS = `TY  - CONF
TI  - 会议论文题名
AU  - 张三
T2  - 全国催化会议论文集
PB  - 化学工业出版社
CY  - 北京
PY  - 2019
SP  - 10
EP  - 20
ER  -`;

const CONF_GBT = '张三. 会议论文题名[C]//全国催化会议论文集. 北京: 化学工业出版社, 2019: 10-20.';

describe('non-journal reference types', () => {
  it('keeps the year, proceedings title, publisher, and place for RIS CONF and CPAPER', () => {
    const conf = parseTaggedReferences(CONF_RIS).papers[0];
    expect(conf).toMatchObject({
      type: 'proceedings-article',
      year: 2019,
      venue: '全国催化会议论文集',
      publisher: '化学工业出版社',
      publicationPlace: '北京',
      pages: '10-20',
    });
    expect(formatGbt7714(conf!)).toBe(CONF_GBT);

    const cpaper = parseTaggedReferences(CONF_RIS.replace('TY  - CONF', 'TY  - CPAPER')).papers[0];
    expect(cpaper).toMatchObject({ year: 2019, venue: '全国催化会议论文集', publicationPlace: '北京' });
    expect(formatGbt7714(cpaper!)).toBe(CONF_GBT);

    const bib = `@inproceedings{zhang2019,
  author = {张三},
  title = {会议论文题名},
  booktitle = {全国催化会议论文集},
  publisher = {化学工业出版社},
  address = {北京},
  year = {2019},
  pages = {10--20}
}`;
    expect(formatGbt7714(parseTaggedReferences(bib).papers[0]!)).toBe(CONF_GBT);
  });

  it('keeps the publication place for books, theses, chapters, and reports', () => {
    const bookGbt = '谭天恩. 化工原理[M]. 北京: 化学工业出版社, 2013.';
    const bookRis = `TY  - BOOK
TI  - 化工原理
AU  - 谭天恩
PB  - 化学工业出版社
CY  - 北京
PY  - 2013
ER  -`;
    const bookEndnote = `%0 Book
%T 化工原理
%A 谭天恩
%I 化学工业出版社
%C 北京
%D 2013`;
    const bookBib = `@book{tan2013,
  author = {谭天恩},
  title = {化工原理},
  publisher = {化学工业出版社},
  address = {北京},
  year = {2013}
}`;
    const bookNote = `{Reference Type}: Book
{Title}: 化工原理
{Author}: 谭天恩
{Publisher}: 化学工业出版社
{Place Published}: 北京
{Year}: 2013`;
    for (const source of [bookRis, bookEndnote, bookBib, bookNote]) {
      const paper = parseTaggedReferences(source).papers[0];
      expect(paper).toMatchObject({ publicationPlace: '北京', year: 2013 });
      expect(formatGbt7714(paper!)).toBe(bookGbt);
    }

    const thesis = parseTaggedReferences(`TY  - THES
TI  - 吸收过程
AU  - 张三
PB  - 某大学
CY  - 合肥
PY  - 2020
ER  -`).papers[0];
    expect(formatGbt7714(thesis!)).toBe('张三. 吸收过程[D]. 合肥: 某大学, 2020.');

    const chapter = parseTaggedReferences(`TY  - CHAP
TI  - 章节题名
AU  - 张三
T2  - 化工手册
PB  - 化学工业出版社
CY  - 北京
PY  - 2016
SP  - 10
EP  - 20
ER  -`).papers[0];
    expect(formatGbt7714(chapter!)).toBe('张三. 章节题名[M]//化工手册. 北京: 化学工业出版社, 2016: 10-20.');

    const report = parseTaggedReferences(`TY  - RPRT
TI  - 研究报告
AU  - 张三
PB  - 某研究所
CY  - 北京
PY  - 2017
ER  -`).papers[0];
    expect(formatGbt7714(report!)).toBe('张三. 研究报告[R]. 北京: 某研究所, 2017.');
  });

  it('formats electronic, standard, patent, and newspaper records with their GB/T markers', () => {
    const web = parseTaggedReferences(`TY  - ELEC
TI  - 网页资料
AU  - 钱七
PY  - 2022
UR  - https://example.com/a
ER  -`).papers[0];
    expect(web?.type).toBe('electronic');
    expect(formatGbt7714(web!)).toBe('钱七. 网页资料[EB/OL]. (2022). https://example.com/a.');

    const online = parseTaggedReferences(`@online{qian2022,
  author = {钱七},
  title = {网页资料},
  year = {2022},
  url = {https://example.com/a}
}`).papers[0];
    expect(online?.type).toBe('electronic');
    expect(formatGbt7714(online!)).toBe('钱七. 网页资料[EB/OL]. (2022). https://example.com/a.');

    const standard = parseTaggedReferences(`TY  - STAND
TI  - 某标准
AU  - 全国信息
PY  - 2018
PB  - 标准出版社
CY  - 北京
ER  -`).papers[0];
    expect(standard?.type).toBe('standard');
    expect(formatGbt7714(standard!)).toBe('全国信息. 某标准[S]. 北京: 标准出版社, 2018.');

    const patent = parseTaggedReferences(`TY  - PAT
TI  - 一种催化剂
AU  - 赵六
PY  - 2021
ER  -`).papers[0];
    expect(patent?.type).toBe('patent');
    expect(formatGbt7714(patent!)).toBe('赵六. 一种催化剂[P]. 2021.');

    const news = parseTaggedReferences(`TY  - NEWS
TI  - 报纸标题
AU  - 李四
T2  - 人民日报
PY  - 2020
SP  - 5
ER  -`).papers[0];
    expect(news?.type).toBe('newspaper');
    expect(formatGbt7714(news!)).toBe('李四. 报纸标题[N]. 人民日报, 2020(5).');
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

  it('omits an imported id that citation-js would truncate, and still round-trips the record', () => {
    const paper = parseTaggedReferences(CONF_RIS).papers[0]!;
    expect(paper.id).toContain('[');
    const exported = formatRis([paper]);
    expect(exported).not.toContain('ID  - ');
    expect(exported).toContain('TY  - CPAPER');
    expect(exported).toContain('PY  - 2019');
    expect(exported).toContain('T2  - 全国催化会议论文集');
    expect(exported).toContain('PB  - 化学工业出版社');
    expect(exported).toContain('CY  - 北京');
    expect(exported).not.toContain('会议论文题名","');

    const again = parseTaggedReferences(exported).papers[0]!;
    expect(formatGbt7714(again)).toBe(CONF_GBT);
    expect(again.year).toBe(2019);
    expect(again.venue).toBe('全国催化会议论文集');

    const bib = formatBibTeX(paper);
    expect(bib.startsWith('@inproceedings{')).toBe(true);
    expect(bib).toContain('booktitle = {全国催化会议论文集}');
    expect(bib).toContain('year = {2019}');
    expect(bib).toContain('address = {北京}');
    expect(bib).toContain('publisher = {化学工业出版社}');
    expect(bib).not.toContain('booktitle = {化学工业出版社}');
    expect(formatGbt7714(parseTaggedReferences(bib).papers[0]!)).toBe(CONF_GBT);
  });

  it('exports electronic, standard, patent, and newspaper type tags', () => {
    const web = parseTaggedReferences(`TY  - ELEC
TI  - 网页资料
AU  - 钱七
PY  - 2022
UR  - https://example.com/a
ER  -`).papers[0]!;
    expect(formatRis([web])).toContain('TY  - ELEC');
    expect(formatBibTeX(web)).toMatch(/^@online\{/);

    const standard = parseTaggedReferences(`TY  - STAND
TI  - 某标准
AU  - 全国信息
PY  - 2018
ER  -`).papers[0]!;
    expect(formatRis([standard])).toContain('TY  - STAND');
    expect(formatBibTeX(standard)).toMatch(/^@standard\{/);

    const patent = parseTaggedReferences(`TY  - PAT
TI  - 一种催化剂
AU  - 赵六
PY  - 2021
ER  -`).papers[0]!;
    expect(formatRis([patent])).toContain('TY  - PAT');
    expect(formatBibTeX(patent)).toMatch(/^@patent\{/);

    const news = parseTaggedReferences(`TY  - NEWS
TI  - 报纸标题
AU  - 李四
T2  - 人民日报
PY  - 2020
SP  - 5
ER  -`).papers[0]!;
    const newsRis = formatRis([news]);
    expect(newsRis).toContain('TY  - NEWS');
    expect(newsRis).toContain('AU  - 李四');
    const newsBib = formatBibTeX(news);
    expect(newsBib).toContain('type = {newspaper}');
    expect(formatGbt7714(parseTaggedReferences(newsBib).papers[0]!)).toBe('李四. 报纸标题[N]. 人民日报, 2020(5).');
  });

  it('keeps a DOI id that does not contain commas or brackets', () => {
    const { papers } = parseTaggedReferences(`TY  - JOUR
TI  - Example title
AU  - Smith, Ada
DO  - 10.1000/abc
PY  - 2021
ER  -`);
    expect(formatRis(papers)).toContain('ID  - doi:10.1000/abc');
  });
});
