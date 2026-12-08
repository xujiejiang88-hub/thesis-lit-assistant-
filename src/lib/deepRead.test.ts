import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Paper } from '../types';
import { buildDeterministicDeepRead, prepareReading, verifyLocatedClaims } from './deepRead';
import { chunkPages, estimateDeepReadCost, planVisionPages } from './deepReadPlan';
import { buildPdfPages } from './simplePdf';
import { arxivPdfUrl, candidatePdfUrls, isLegalAutomaticPdfUrl, pmcPdfUrl } from './fullText';
import { captionsFromPages, extractPdf, selectReadingPages } from './pdfExtract';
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
  afterEach(() => vi.unstubAllGlobals());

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
    expect(read.basis === 'full-text' || read.basis === 'full-text+figures').toBe(true);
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
      [{ text: '图中读到 64%', evidence: '64', location: 'page image (model-read) p.2', kind: 'result', imageDerived: true }],
      'no matching text layer',
      [2],
    )[0]?.location).toBe('page image (model-read) p.2');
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
    expect(read.caveat).toContain('未调用模型');
    expect(read.caveat).toContain('扫描页');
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
