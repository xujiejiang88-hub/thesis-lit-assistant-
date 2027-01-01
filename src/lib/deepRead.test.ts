import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DeepRead, Paper } from '../types';
import {
  analyzeReading,
  buildDeterministicDeepRead,
  cachePdfBytes,
  clearCachedPdfBytes,
  deepReadWritingPayload,
  imagePromptLabel,
  prepareReading,
  readingSummary,
  verifyLocatedClaims,
  type PreparedReading,
} from './deepRead';
import { chunkPages, claimNumbers, estimateDeepReadCost, numbersGroundedIn, planVisionPages } from './deepReadPlan';
import { buildPdfPages } from './simplePdf';
import { arxivPdfUrl, candidatePdfUrls, isLegalAutomaticPdfUrl, pmcPdfUrl } from './fullText';
import { captionsFromPages, extractPdf, selectReadingPages } from './pdfExtract';
import * as pdfExtract from './pdfExtract';
import { newProject } from './pipelineModel';
import { PROVIDERS } from './providers';
import { getUploadedPdf, listProjects, putProject, putUploadedPdf } from './projectDb';
import { checkMatches } from './resultsModel';
import { buildSimplePdf } from './simplePdf';

const paper: Paper = {
  id: 'doi:10.1000/deep',
  doi: '10.1000/deep',
  title: 'Oxide-derived copper for ethylene',
  authors: [{ displayName: 'Ada Lovelace', given: 'Ada', family: 'Lovelace' }],
  year: 2024,
  venue: 'ACS Catalysis',
  citations: 12,
  abstract: 'Copper catalysts reduced carbon dioxide in alkaline electrolyte.',
  isOpenAccess: true,
  oaUrl: 'https://oa.example.org/landing',
  pdfUrl: 'https://oa.example.org/paper.pdf',
  recordUrl: null,
  volume: '14',
  issue: '2',
  pages: '1-8',
  language: 'en',
  type: 'journal-article',
  sources: ['openalex'],
};

describe('legal full-text URLs', () => {
  it('rewrites arXiv and PMC links and rejects pirate hosts', () => {
    expect(arxivPdfUrl('https://arxiv.org/abs/2401.01234v2')).toBe('https://arxiv.org/pdf/2401.01234v2.pdf');
    expect(pmcPdfUrl('https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/')).toBe(
      'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/pdf/',
    );
    expect(isLegalAutomaticPdfUrl('https://sci-hub.se/10.1000/x')).toBeNull();
    expect(isLegalAutomaticPdfUrl('http://oa.example.org/paper.pdf')).toBeNull();
    expect(candidatePdfUrls({ pdfUrl: 'https://arxiv.org/abs/2401.01234', oaUrl: null, recordUrl: null })).toEqual([
      'https://arxiv.org/pdf/2401.01234.pdf',
    ]);
  });
});

describe('deep read of a legal PDF', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearCachedPdfBytes();
  });

  it('extracts an uploaded or OA PDF and keeps only quotes that occur in that text', async () => {
    const pdf = buildSimplePdf('Faradaic efficiency reached 64 percent.');
    const extracted = await extractPdf(pdf.slice());
    expect(extracted.text).toContain('64 percent');
    expect(extracted.pages[0]?.page).toBe(1);

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://oa.example.org/paper.pdf',
      arrayBuffer: async () => pdf.slice().buffer,
    })));
    const prepared = await prepareReading({ paper, email: '', stored: null, figureImages: [] });
    expect(prepared.fetchNote).toBeNull();
    expect(prepared.missingFullText).toBe(false);
    expect(prepared.sourceKind).toBe('oa-pdf');
    expect(prepared.text).toContain('Faradaic efficiency reached 64 percent');

    const read = buildDeterministicDeepRead(paper, prepared, '铜基催化剂');
    expect(read.basis).toBe('full-text');
    expect(read.claims.some((claim) => claim.location === 'p.1' && claim.evidence.includes('64 percent'))).toBe(true);
    expect(read.caveat).toContain('未调用模型');

    expect(verifyLocatedClaims(
      [{ text: '编造的法拉第效率', evidence: 'this sentence was never in the pdf', location: 'p.9', kind: 'result' }],
      prepared.text,
    )).toEqual([]);
    expect(checkMatches(
      [{ claim: 1, paper: 1, relation: 'supports', quote: 'Faradaic efficiency reached 64 percent', reason: '全文原句' }],
      1,
      [{ ...paper, abstract: 'too short' }],
      { [paper.id]: prepared.text },
    ).get(1)?.[0]?.quote).toContain('64 percent');
  });

  it('falls back to the abstract when the OA link is not a PDF', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>paywall</html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    const prepared = await prepareReading({
      paper: { ...paper, id: 'html-not-pdf' },
      email: '',
      stored: null,
      figureImages: [],
    });
    expect(prepared.basis).toBe('abstract');
    expect(prepared.missingFullText).toBe(true);
    const read = buildDeterministicDeepRead(paper, prepared, '课题');
    expect(read.basis).toBe('abstract');
    expect(read.caveat).toContain('摘要');
    expect(read.sourceText).toBe('');
  });

  it('plans scanned and figure pages, chunks the whole paper, and keeps a late-page quote', async () => {
    const pages = [
      { page: 1, text: 'Introduction to copper catalysts for ethylene.' },
      { page: 2, text: '' },
      { page: 3, text: 'Fig. 1 copper selectivity versus potential for the foil.' },
      { page: 11, text: 'UNIQUEPAGE11TOKEN copper foil baseline remained unchanged throughout.' },
    ];
    const plan = planVisionPages(pages, [3], 6);
    expect(plan.scannedPages).toEqual([2]);
    expect(plan.figurePages).toEqual([3]);
    expect(plan.renderPages).toEqual([2, 3]);
    const chunks = chunkPages(
      Array.from({ length: 12 }, (_, index) => ({ page: index + 1, text: `Methods paragraph ${index + 1}. `.repeat(80) })),
      [],
    );
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flatMap((chunk) => chunk.pages).map((page) => page.page)).toContain(12);
    expect(estimateDeepReadCost({ pageCount: null, maxPages: 40, maxImages: 6 }).capped).toBe(true);
    expect(verifyLocatedClaims(
      [{ text: '图中读到效率', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] ',
      [2],
      [{ page: 2, text: '' }],
    )[0]).toMatchObject({ location: 'page image (model-read) p.2', unverified: true });
    expect(verifyLocatedClaims(
      [{ text: '图中读到 64%', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] scan shows 64 percent',
      [2],
      [{ page: 2, text: 'scan shows 64 percent' }],
    )[0]?.location).toBe('page image (model-read) p.2');
    expect(verifyLocatedClaims(
      [{ text: '图中读到 64%', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] scan shows no number',
      [2],
      [{ page: 2, text: 'scan shows no number' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到催化剂', evidence: 'cat', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] scan shows the catalyst',
      [2],
      [{ page: 2, text: 'scan shows the catalyst' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到 mol', evidence: 'mol', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] concentration 5 µmol',
      [2],
      [{ page: 2, text: 'concentration 5 µmol' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到 CO', evidence: 'CO', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] release of CO₂',
      [2],
      [{ page: 2, text: 'release of CO₂' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到 12', evidence: '12', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] width 12μm',
      [2],
      [{ page: 2, text: 'width 12μm' }],
    )[0]?.evidence).toBe('12');
    expect(verifyLocatedClaims(
      [{ text: '图中读到 64%', evidence: '64%', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] yield 64%μm',
      [2],
      [{ page: 2, text: 'yield 64%μm' }],
    )[0]?.evidence).toBe('64%');
    expect(verifyLocatedClaims(
      [{ text: '图中读到 １２', evidence: '１２', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] width １２μm',
      [2],
      [{ page: 2, text: 'width １２μm' }],
    )[0]?.evidence).toBe('１２');
    expect(verifyLocatedClaims(
      [{ text: '图中读到 12', evidence: '12', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] the 12th sample',
      [2],
      [{ page: 2, text: 'the 12th sample' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到 12', evidence: '12', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] rate 12e-3',
      [2],
      [{ page: 2, text: 'rate 12e-3' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到区间', evidence: '12-', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] range 12-15',
      [2],
      [{ page: 2, text: 'range 12-15' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到样本量', evidence: 'n=', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] reported n=12',
      [2],
      [{ page: 2, text: 'reported n=12' }],
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '图中读到 64', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] 效率64%',
      [2],
      [{ page: 2, text: '效率64%' }],
    )[0]?.evidence).toBe('64');
    expect(verifyLocatedClaims(
      [{ text: '图中读到铜箔', evidence: '铜箔', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      '[p.2] 图中铜箔催化剂',
      [2],
      [{ page: 2, text: '图中铜箔催化剂' }],
    )[0]?.evidence).toBe('铜箔');
    expect(verifyLocatedClaims(
      [{ text: '图中读到 64%', evidence: '64', location: 'page image (model-read) p.9', kind: 'result', imageDerived: true }],
      'no matching text layer',
      [2],
    )).toEqual([]);

    const pdf = buildPdfPages([
      'Introduction to copper catalysts for ethylene.',
      null,
      'Fig. 1 copper selectivity versus potential for the foil.',
      ...Array.from({ length: 7 }, () => 'Background sentence about the reactor setup and electrodes.'),
      'UNIQUEPAGE11TOKEN copper foil baseline remained unchanged throughout.',
      'Conclusion sentence about the copper cathode stability.',
    ]);
    const extracted = await extractPdf(pdf, 40);
    expect(extracted.pages).toHaveLength(12);
    expect(extracted.pages[1]?.text ?? '').toBe('');
    expect(extracted.text).toContain('UNIQUEPAGE11TOKEN');
    const prepared = await prepareReading({
      paper: { ...paper, id: 'upload-long', pdfUrl: null, oaUrl: null },
      email: '',
      stored: {
        sourceKind: 'upload',
        sourceLabel: 'long.pdf',
        text: extracted.text,
        pages: extracted.pages,
        figureCaptions: extracted.captions,
        oaPdfUrl: null,
        landingUrl: null,
        updatedAt: new Date().toISOString(),
      },
      figureImages: [],
    });
    const read = buildDeterministicDeepRead(paper, prepared, '铜催化', true);
    expect(read.claims.some((claim) => claim.evidence.includes('UNIQUEPAGE11TOKEN'))).toBe(true);
    expect(read.scannedPages).toContain(2);
    expect(read.figurePages).toContain(3);
    expect(read.basis).toBe('full-text');
    expect(read.caveat).toContain('未调用模型');
    expect(read.caveat).toContain('扫描页');
    expect(read.caveat).not.toContain('已读全文和图');
  });

  it('prefers method and result pages when choosing what to send', () => {
    const pages = [
      { page: 1, text: 'A short introduction to the catalyst.' },
      { page: 2, text: 'Methods used a copper cathode and alkaline electrolyte for the experiment.' },
      { page: 3, text: 'Acknowledgement and funding only, without results.' },
      { page: 4, text: 'Results showed ethylene selectivity above the foil baseline. Fig. 2 Faradaic efficiency versus potential.' },
    ];
    const selected = selectReadingPages(pages, 3, 500);
    expect(selected.map((page) => page.page)).toEqual([1, 2, 4]);
    expect(captionsFromPages(selected).some((item) => item.page === 4 && /Fig\. 2/i.test(item.caption))).toBe(true);
  });
});

const sentence = 'Faradaic efficiency reached 64 percent in alkaline electrolyte.';

function storedOa(pages: Array<{ page: number; text: string }>, oaPdfUrl: string | null): NonNullable<Parameters<typeof prepareReading>[0]['stored']> {
  return {
    sourceKind: 'oa-pdf',
    sourceLabel: '开放获取 PDF',
    text: pages.map((page) => `[p.${page.page}] ${page.text}`).join('\n'),
    pages,
    figureCaptions: [],
    oaPdfUrl,
    landingUrl: null,
    updatedAt: new Date().toISOString(),
  };
}

function preparedFixture(overrides: Partial<PreparedReading> = {}): PreparedReading {
  return {
    basis: 'full-text',
    sourceKind: 'oa-pdf',
    sourceLabel: '开放获取 PDF',
    text: `[p.1] ${sentence}`,
    pages: [{ page: 1, text: sentence }, { page: 2, text: '' }],
    pageCount: 12,
    imageOpPages: [],
    scannedPages: [2],
    figurePages: [9],
    truncated: false,
    pdfBytes: null,
    figureNotes: [
      { caption: 'p.2 含图或表', page: 2, sentToModel: false },
      { caption: 'p.9 含图或表', page: 9, sentToModel: false },
    ],
    oaPdfUrl: 'https://oa.example.org/paper.pdf',
    landingUrl: null,
    missingFullText: false,
    fetchNote: null,
    stored: null,
    ...overrides,
  };
}

function summaryRead(patch: Partial<DeepRead>): DeepRead {
  return {
    basis: 'full-text',
    sourceKind: 'oa-pdf',
    sourceLabel: '开放获取 PDF',
    pageCount: 12,
    pagesRead: 12,
    methods: '方法',
    keyResults: [],
    limitations: '局限',
    relation: 'unclear',
    relationDetail: '关系',
    claims: [],
    figureNotes: [],
    sourceText: sentence,
    missingFullText: false,
    oaPdfUrl: null,
    landingUrl: null,
    caveat: '',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  };
}

const visionConfig = { ...PROVIDERS.grok, provider: 'grok' as const, apiKey: 'test-key-12345678' };

function installModel(reduceResults: unknown) {
  return vi.fn(async (_url: string, init?: RequestInit) => {
    const body = String(init?.body ?? '');
    const content = body.includes('已核验的分段笔记')
      ? JSON.stringify({
        methods: '铜阴极实验',
        keyResults: reduceResults,
        limitations: '已读文本未单列局限。',
        relation: 'supports',
        relationDetail: '与铜催化课题相关。',
      })
      : JSON.stringify({
        claims: [
          { text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false },
          { text: '图里的数字', evidence: '64', location: 'page image (model-read) p.9', kind: 'result', imageDerived: true },
        ],
      });
    return Response.json({ choices: [{ message: { content } }] });
  });
}

describe('honest deep-read scope', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearCachedPdfBytes();
  });

  it('labels rendered pages and user uploads separately', () => {
    expect(imagePromptLabel({ dataUrl: 'data:image/jpeg;base64,AA', caption: 'page image (model-read) p.4', source: 'page' })).toBe('页面图片 p.4');
    expect(imagePromptLabel({ dataUrl: 'data:image/png;base64,AA', caption: 'plot.png', source: 'upload' })).toBe('用户上传的图：plot.png');
    expect(imagePromptLabel({ dataUrl: 'data:image/jpeg;base64,AA', caption: 'page image (model-read) p.4' })).not.toContain('用户上传的图');
  });

  it('states how many pages were processed and mentions skipped pages only when the cap truncates', () => {
    const full = readingSummary(summaryRead({ pagesRead: 12, pageCount: 12, truncated: false }));
    expect(full).toContain('12 页');
    expect(full).not.toContain('后面的页未读');
    expect(full).not.toContain('节选');
    const cut = readingSummary(summaryRead({ pagesRead: 40, pageCount: 80, truncated: true }));
    expect(cut).toContain('已处理 40/80 页，后面的页未读');
    expect(readingSummary(summaryRead({ basis: 'full-text+figures', pagesRead: 12, pageCount: 12 }))).toContain('图表');
  });

  it('does not call the basis full-text+figures when scanned pages were only detected', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const prepared = await prepareReading({
      paper: { ...paper, id: 'detected-not-sent' },
      email: '',
      stored: storedOa([
        { page: 1, text: 'Introduction to copper catalysts for ethylene selectivity.' },
        { page: 2, text: '' },
      ], 'https://oa.example.org/paper.pdf'),
      figureImages: [{ dataUrl: 'data:image/png;base64,AAAA', caption: 'plot.png' }],
      needPageImages: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prepared.basis).toBe('full-text');
    expect(prepared.scannedPages).toContain(2);
    expect(prepared.figureNotes.some((note) => note.page === null)).toBe(true);
  });

  it('re-fetches a legal OA PDF when stored text has no bytes and images are needed', async () => {
    const pdf = buildPdfPages([
      'Introduction to copper catalysts for ethylene selectivity.',
      null,
    ]);
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      url: String(url),
      arrayBuffer: async () => pdf.slice().buffer,
    }));
    vi.stubGlobal('fetch', fetchMock);
    const paperId = 'oa-refetch';
    const prepared = await prepareReading({
      paper: { ...paper, id: paperId },
      email: '',
      stored: storedOa([
        { page: 1, text: 'Introduction to copper catalysts for ethylene selectivity.' },
        { page: 2, text: '' },
      ], 'https://oa.example.org/paper.pdf'),
      figureImages: [],
      projectId: 'oa-project',
      needPageImages: true,
    });
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toContain('https://oa.example.org/paper.pdf');
    expect(prepared.pdfBytes).not.toBeNull();
    expect(prepared.basis).toBe('full-text');
    expect(prepared.scannedPages).toContain(2);
    expect(await getUploadedPdf('oa-project', paperId)).toBeNull();

    fetchMock.mockClear();
    clearCachedPdfBytes();
    const cachedPdf = buildSimplePdf('Cached bytes should not be downloaded again.');
    cachePdfBytes('oa-cached', cachedPdf);
    const cached = await prepareReading({
      paper: { ...paper, id: 'oa-cached' },
      email: '',
      stored: storedOa([{ page: 1, text: 'Cached bytes should not be downloaded again today.' }, { page: 2, text: '' }], 'https://oa.example.org/paper.pdf'),
      figureImages: [],
      needPageImages: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cached.pdfBytes).not.toBeNull();

    const pirate = await prepareReading({
      paper: { ...paper, id: 'pirate-pdf', pdfUrl: 'https://sci-hub.se/10.1000/x', oaUrl: 'https://sci-hub.se/10.1000/x', recordUrl: null },
      email: '',
      stored: storedOa([{ page: 1, text: 'Introduction to copper catalysts for ethylene selectivity.' }, { page: 2, text: '' }], 'https://sci-hub.se/10.1000/x'),
      figureImages: [],
      needPageImages: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pirate.pdfBytes).toBeNull();
    expect(pirate.basis).toBe('full-text');
    expect(pirate.scannedPages).toContain(2);

    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const blocked = await prepareReading({
      paper: { ...paper, id: 'oa-cors' },
      email: '',
      stored: storedOa([{ page: 1, text: 'Introduction to copper catalysts for ethylene selectivity.' }, { page: 2, text: '' }], 'https://oa.example.org/blocked.pdf'),
      figureImages: [],
      needPageImages: true,
    });
    expect(blocked.basis).toBe('full-text');
    expect(blocked.pdfBytes).toBeNull();
    expect(blocked.fetchNote).toContain('上传 PDF');
  });

  it('reads a persisted upload after the memory cache is empty and does not download over it', async () => {
    const pdf = buildSimplePdf('Persisted cathode stability exceeded 80 hours in the test.');
    const fetchMock = vi.fn(async () => { throw new Error('should not download'); });
    vi.stubGlobal('fetch', fetchMock);
    await putUploadedPdf('proj-persist', 'persisted-upload-paper', pdf);
    const prepared = await prepareReading({
      paper: { ...paper, id: 'persisted-upload-paper', pdfUrl: 'https://oa.example.org/paper.pdf' },
      email: '',
      stored: {
        sourceKind: 'upload',
        sourceLabel: 'library-copy.pdf',
        text: 'stale text that should be replaced from the saved pdf bytes.',
        pages: [
          { page: 1, text: 'stale text that should be replaced from the saved pdf bytes.' },
          { page: 2, text: '' },
        ],
        figureCaptions: [],
        oaPdfUrl: null,
        landingUrl: null,
        updatedAt: new Date().toISOString(),
      },
      figureImages: [],
      projectId: 'proj-persist',
      needPageImages: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prepared.sourceKind).toBe('upload');
    expect(prepared.sourceLabel).toBe('library-copy.pdf');
    expect(prepared.text).toContain('80 hours');
    expect(prepared.pdfBytes).not.toBeNull();
    expect(prepared.basis).toBe('full-text');
  });

  it('keeps full-text when the model ran but no page image was sent', async () => {
    vi.stubGlobal('fetch', installModel([
      { text: '图中未见的数字', evidence: '99', location: 'page image (model-read) p.9', kind: 'result', imageDerived: true },
      { text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false },
    ]));
    const read = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture(),
      figureImages: [],
      userFindings: [],
    });
    expect(read.basis).toBe('full-text');
    expect(read.caveat).toContain('模型已阅读文字层');
    expect(read.caveat).not.toContain('没有调用模型');
    expect(read.caveat).not.toContain('未调用模型');
    expect(read.caveat).toContain('没有可渲染的 PDF');
    expect(read.keyResults.some((item) => item.location.includes('p.9'))).toBe(false);
    expect(read.keyResults.some((item) => item.evidence === sentence)).toBe(true);
    expect(read.claims.some((claim) => claim.location.includes('p.9'))).toBe(false);
  });

  it('says the text was read when rendering returns nothing or the image cap is zero', async () => {
    vi.stubGlobal('fetch', installModel([
      { text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false },
    ]));
    const renderedNothing = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture({ pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]) }),
      figureImages: [],
      userFindings: [],
    });
    expect(renderedNothing.basis).toBe('full-text');
    expect(renderedNothing.caveat).toContain('页面渲染没有得到图片');
    expect(renderedNothing.caveat).not.toContain('未调用模型');
    const capped = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture({ pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]) }),
      figureImages: [],
      userFindings: [],
      limits: { maxPages: 40, maxImages: 0 },
    });
    expect(capped.basis).toBe('full-text');
    expect(capped.caveat).toContain('图片数量上限是 0');
    expect(capped.caveat).not.toContain('没有调用模型');
  });

  it('keeps an image claim only for a page that was sent, and labels that page as a page image', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      const content = body.includes('已核验的分段笔记')
        ? JSON.stringify({
          methods: '铜阴极实验',
          keyResults: [
            { text: '扫描页上的读数', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true },
            { text: '图中未见的数字', evidence: '99', location: 'page image (model-read) p.9', kind: 'result', imageDerived: true },
            { text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false },
          ],
          limitations: '已读文本未单列局限。',
          relation: 'supports',
          relationDetail: '与铜催化课题相关。',
        })
        : JSON.stringify({
          claims: [
            { text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false },
            { text: '扫描页上的读数', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true },
            { text: '图里的数字', evidence: '64', location: 'page image (model-read) p.9', kind: 'result', imageDerived: true },
          ],
        });
      return Response.json({ choices: [{ message: { content } }] });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(pdfExtract, 'renderPdfPageJpeg').mockImplementation(async (_data, page) => (
      page === 2 ? 'data:image/jpeg;base64,AAAA' : null
    ));
    const read = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture({
        pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]),
        figureNotes: [
          { caption: 'p.2 含图或表', page: 2, sentToModel: false },
          { caption: 'p.9 含图或表', page: 9, sentToModel: false },
          { caption: 'plot.png', page: null, sentToModel: false },
        ],
      }),
      figureImages: [{ dataUrl: 'data:image/png;base64,BBBB', caption: 'plot.png', source: 'upload' }],
      userFindings: [],
      limits: { maxPages: 40, maxImages: 6 },
    });
    const bodies = fetchMock.mock.calls.map((call) => String(call[1]?.body ?? '')).join('\n');
    expect(bodies).toContain('页面图片 p.2');
    expect(bodies).toContain('用户上传的图：plot.png');
    expect(bodies).not.toContain('用户上传的图：page image');
    expect(bodies).not.toContain('用户上传的图：页面图片');
    expect(read.basis).toBe('full-text+figures');
    expect(read.claims.some((claim) => claim.location === 'page image (model-read) p.2' && claim.unverified)).toBe(true);
    expect(read.keyResults.some((item) => item.location.includes('p.2'))).toBe(false);
    expect(read.keyResults.some((item) => item.location.includes('p.9'))).toBe(false);
    expect(read.figureNotes.find((note) => note.page === 2)?.sentToModel).toBe(true);
    expect(read.figureNotes.find((note) => note.page === 9)?.sentToModel).toBe(false);
    expect(read.figureNotes.find((note) => note.page === null)?.sentToModel).toBe(true);
    expect(read.caveat).not.toContain('没有调用模型');
  });

  it('sends uploaded figures that survive a simulated project reload', async () => {
    const project = newProject('图重载', 'step', { includeImports: true, useS2: false, imports: [] });
    const figure = { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', caption: 'reload-plot.png' };
    const saved = await putProject({ ...project, figureUploads: { [paper.id]: [figure] } });
    const reloaded = (await listProjects()).find((item) => item.id === saved.id);
    const images = reloaded?.figureUploads?.[paper.id] ?? [];
    expect(images).toEqual([figure]);
    const fetchMock = installModel([
      { text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false },
    ]);
    vi.stubGlobal('fetch', fetchMock);
    const read = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture({
        scannedPages: [],
        figurePages: [],
        figureNotes: [{ caption: figure.caption, page: null, sentToModel: false }],
      }),
      figureImages: images,
      userFindings: [],
    });
    const bodies = fetchMock.mock.calls.map((call) => String(call[1]?.body ?? '')).join('\n');
    expect(bodies).toContain('用户上传的图：reload-plot.png');
    expect(read.basis).toBe('full-text+figures');
    expect(read.figureNotes.find((note) => note.page === null)?.sentToModel).toBe(true);
  });
});

describe('deep-read claim honesty gates', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearCachedPdfBytes();
  });

  it('drops claim text that adds a number missing from the evidence, and corrects a wrong page', () => {
    const corpus = `[p.1] ${sentence}`;
    const pages = [{ page: 1, text: sentence }];
    expect(verifyLocatedClaims(
      [{ text: '法拉第效率达到 99%', evidence: sentence, location: 'p.1', kind: 'result' }],
      corpus,
      [],
      pages,
    )).toEqual([]);
    expect(verifyLocatedClaims(
      [{ text: '法拉第效率达到 64%', evidence: sentence, location: 'p.99', kind: 'result' }],
      corpus,
      [],
      pages,
    )[0]?.location).toBe('p.1');
    expect(claimNumbers('Faradaic efficiency reached 64.')).toEqual(['64']);
    expect(numbersGroundedIn('法拉第效率达到 64%', 'Faradaic efficiency reached 64.')).toBe(true);
    expect(numbersGroundedIn('样本有 1200 个', 'the sample contained 1,200 particles')).toBe(true);
    expect(numbersGroundedIn('效率 64', '效率达到６４')).toBe(true);
    expect(numbersGroundedIn('效率 99', '效率达到 64.')).toBe(false);
    expect(claimNumbers('1.5 200')).toEqual(['1.5', '200']);
    expect(claimNumbers('64 200')).toEqual(['64', '200']);
    const ended = 'Faradaic efficiency reached 64.';
    expect(verifyLocatedClaims(
      [{ text: '法拉第效率达到 64', evidence: ended, location: 'p.1', kind: 'result' }],
      `[p.1] ${ended}`,
      [],
      [{ page: 1, text: ended }],
    )[0]?.text).toBe('法拉第效率达到 64');
    expect(verifyLocatedClaims(
      [{ text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result' }],
      `[p.1] ${sentence}`,
      [],
      [{ page: 1, text: '' }],
    )[0]?.evidence).toBe(sentence);
  });

  it('keeps unverified image notes off the summary reducer', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      const content = body.includes('已核验的分段笔记')
        ? JSON.stringify({
          methods: '扫描页显示催化剂稳定',
          keyResults: [],
          limitations: '图中没有对照',
          relation: 'unclear',
          relationDetail: '扫描页支持该判断',
        })
        : JSON.stringify({
          claims: [{
            text: '扫描页显示催化剂稳定',
            evidence: '催化剂稳定',
            location: 'page image (model-read) p.2',
            kind: 'result',
            imageDerived: true,
          }],
        });
      return Response.json({ choices: [{ message: { content } }] });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(pdfExtract, 'renderPdfPageJpeg').mockImplementation(async () => 'data:image/jpeg;base64,AAAA');
    const read = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture({
        text: '',
        pages: [{ page: 2, text: '' }],
        scannedPages: [2],
        figurePages: [],
        figureNotes: [{ caption: 'p.2 扫描页', page: 2, sentToModel: false }],
        pdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]),
      }),
      figureImages: [],
      userFindings: [],
    });
    const bodies = fetchMock.mock.calls.map((call) => String(call[1]?.body ?? '')).join('\n');
    expect(bodies).not.toContain('已核验的分段笔记');
    expect(read.claims[0]).toMatchObject({ unverified: true, imageDerived: true });
    expect(read.methods).not.toContain('催化剂稳定');
    expect(read.keyResults.every((item) => !item.text.includes('催化剂稳定'))).toBe(true);
    expect(read.relationDetail).not.toContain('未调用模型');
    expect(read.caveat).not.toContain('没有调用模型');
  });

  it('falls back from invented method numbers to a verified excerpt, and keeps typeset on verified claims', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      const content = body.includes('已核验的分段笔记')
        ? JSON.stringify({
          methods: '阴极在 99 小时后失效',
          keyResults: [{ text: '法拉第效率达到 99%', evidence: sentence, location: 'p.1', kind: 'result' }],
          limitations: '样本只有 3 个',
          relation: 'supports',
          relationDetail: '效率达到 99%',
        })
        : JSON.stringify({
          claims: [{ text: '法拉第效率', evidence: sentence, location: 'p.1', kind: 'result', imageDerived: false }],
        });
      return Response.json({ choices: [{ message: { content } }] });
    }));
    const read = await analyzeReading({
      config: visionConfig,
      topic: '铜基催化剂',
      paper,
      prepared: preparedFixture({ scannedPages: [], figurePages: [], figureNotes: [] }),
      figureImages: [],
      userFindings: [],
    });
    expect(read.methods).not.toContain('99');
    expect(read.limitations).not.toContain('3');
    expect(read.relationDetail).not.toContain('99');
    expect(read.keyResults.every((item) => !item.text.includes('99'))).toBe(true);
    expect(read.claims[0]?.evidence).toBe(sentence);

    const payload = deepReadWritingPayload({
      ...read,
      methods: '阴极在 99 小时后失效',
      limitations: '样本只有 3 个',
      relationDetail: '效率达到 99%',
      keyResults: [{ text: '法拉第效率达到 99%', location: 'p.1', evidence: sentence }],
    });
    expect(payload.methods).not.toContain('99');
    expect(payload.limitations).not.toContain('3');
    expect(payload.relationDetail).toBe('');
    expect(payload.claims[0]?.evidence).toBe(sentence);
    expect(payload.keyResults.every((item) => !item.text.includes('99'))).toBe(true);
  });
});
