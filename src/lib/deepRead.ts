import type { DeepRead, Paper, ReadBasis, StoredFullText } from '../types';
import {
  chunkPages,
  clampDeepReadLimits,
  type DeepReadLimits,
  groundedSummary,
  numbersGroundedIn,
  pageList,
  pagesFromCorpus,
  planVisionPages,
  spreadPageSentences,
  verifyLocatedClaims,
} from './deepReadPlan';
import { candidatePdfUrls, discoverOaPdfUrl, fetchLegalPdf, isLegalAutomaticPdfUrl } from './fullText';
import { getUploadedPdf } from './projectDb';
import { complete, type LlmPart } from './llm';
import { clip, extractJson, objectOf, stringList } from './llmJson';
import { extractPdf, renderPdfPageJpeg, type PdfPageText } from './pdfExtract';
import { supportsVision, type LlmConfig } from './providers';
import { safeHttpUrl } from './text';

export { verifyLocatedClaims };

export interface FigureImage {
  dataUrl: string;
  caption: string;
  /** Rendered PDF pages are `page`. Files the user attached are `upload`. */
  source?: 'page' | 'upload';
}

export interface PreparedReading {
  basis: ReadBasis;
  sourceKind: DeepRead['sourceKind'];
  sourceLabel: string;
  text: string;
  pages: PdfPageText[];
  pageCount: number | null;
  imageOpPages: number[];
  scannedPages: number[];
  figurePages: number[];
  truncated: boolean;
  pdfBytes: Uint8Array | null;
  figureNotes: DeepRead['figureNotes'];
  oaPdfUrl: string | null;
  landingUrl: string | null;
  missingFullText: boolean;
  fetchNote: string | null;
  stored: StoredFullText | null;
}

const pdfByteCache = new Map<string, Uint8Array>();

export function cachePdfBytes(paperId: string, bytes: Uint8Array): void {
  pdfByteCache.set(paperId, bytes.slice());
}

export function clearCachedPdfBytes(paperId?: string): void {
  if (paperId) pdfByteCache.delete(paperId);
  else pdfByteCache.clear();
}

/** Prompt label for one image part. Rendered PDF pages stay page images; only user files say 用户上传的图. */
export function imagePromptLabel(image: FigureImage): string {
  const rendered = image.caption.match(/page image \(model-read\) p\.(\d+)/i);
  if (image.source === 'page' || rendered) {
    const page = rendered?.[1] ?? image.caption.match(/p\.(\d+)/i)?.[1];
    return page ? `页面图片 p.${page}` : `页面图片：${image.caption || '未标注页码'}`;
  }
  return `用户上传的图：${image.caption || '无图注'}`;
}

export function readingPageScope(read: Pick<DeepRead, 'pagesRead' | 'pageCount' | 'truncated'>): string {
  const readCount = read.pagesRead ?? read.pageCount ?? 0;
  const total = read.pageCount ?? readCount;
  if (!readCount) return '';
  if (read.truncated && total > readCount) return `已处理 ${readCount}/${total} 页，后面的页未读`;
  return `${readCount} 页`;
}

export interface ReadProgress {
  page: number;
  pageCount: number;
  chunk: number;
  chunkCount: number;
}

export function quotableFromReads(reads: Record<string, DeepRead> | undefined): Record<string, string> {
  const extras: Record<string, string> = {};
  for (const [id, read] of Object.entries(reads ?? {})) {
    if (read.sourceText.trim()) extras[id] = read.sourceText;
  }
  return extras;
}

/** Payload for thesis typesetting: only claims and summaries that still pass the source gates. */
export function deepReadWritingPayload(deep: DeepRead, abstract = ''): {
  source: string;
  methods: string;
  keyResults: DeepRead['keyResults'];
  limitations: string;
  relation: DeepRead['relation'];
  relationDetail: string;
  caveat: string;
  claims: DeepRead['claims'];
} {
  const corpus = deep.sourceText.trim() || abstract.trim();
  const pages = pagesFromCorpus(deep.sourceText);
  const sentPages = deep.figureNotes.flatMap((note) => (note.sentToModel && note.page ? [note.page] : []));
  const claims = verifyLocatedClaims(deep.claims, corpus, sentPages, pages).filter((claim) => !claim.unverified);
  const keyResults = deep.keyResults.flatMap((item) => {
    const checked = verifyLocatedClaims([{ ...item, kind: 'result' }], corpus, sentPages, pages)[0];
    if (!checked || checked.unverified) return [];
    return [{ text: checked.text, location: checked.location, evidence: checked.evidence }];
  });
  return {
    source: deep.sourceLabel,
    methods: groundedSummary(deep.methods, claims, corpus, 'method', claims.find((claim) => claim.kind === 'method')?.text || '', 500),
    keyResults: (keyResults.length ? keyResults : claims.filter((claim) => claim.kind === 'result').map((claim) => ({
      text: claim.text,
      location: claim.location,
      evidence: claim.evidence,
    }))).slice(0, 4),
    limitations: groundedSummary(deep.limitations, claims, corpus, 'limitation', '', 300),
    relation: deep.relation,
    relationDetail: numbersGroundedIn(deep.relationDetail, corpus) ? deep.relationDetail.slice(0, 400) : '',
    caveat: deep.caveat.slice(0, 240),
    claims: claims.slice(0, 8).map((claim) => ({
      text: claim.text,
      evidence: claim.evidence,
      location: claim.location,
      kind: claim.kind,
      ...(claim.imageDerived ? { imageDerived: true } : {}),
    })),
  };
}

export function readingSummary(read: DeepRead | undefined): string {
  if (!read) return '未做深度阅读，下游只应使用题录与摘要。';
  const scope = readingPageScope(read);
  const pages = scope ? `（${scope}）` : '';
  if (read.basis === 'full-text+figures') return `已读全文并处理图表${pages}（${read.sourceLabel}）。`;
  if (read.basis === 'full-text') return `已读全文${pages}（${read.sourceLabel}），未发送图片。`;
  if (read.basis === 'abstract') return '只有摘要，没有读到全文。';
  return '只有题名，不能当作研究发现。';
}

export function buildDeterministicDeepRead(paper: Paper, prepared: PreparedReading, topic: string, vision = false): DeepRead {
  const now = new Date().toISOString();
  const picked = prepared.pages.length
    ? spreadPageSentences(prepared.pages)
    : spreadPageSentences([{ page: 0, text: paper.abstract }]);
  const claims = picked.map((item, index) => ({
    text: item.sentence,
    evidence: item.sentence,
    location: item.page > 0 ? `p.${item.page}` : '摘要',
    kind: index === 0 ? 'method' as const : 'result' as const,
  }));
  const chunks = chunkPages(prepared.pages, prepared.figurePages);
  return {
    basis: prepared.basis,
    sourceKind: prepared.sourceKind,
    sourceLabel: prepared.sourceLabel,
    pageCount: prepared.pageCount,
    pagesRead: prepared.pages.length || undefined,
    chunkCount: prepared.pages.length ? chunks.length : undefined,
    scannedPages: prepared.scannedPages,
    figurePages: prepared.figurePages,
    methods: claims[0]?.text || (prepared.text.trim() ? '已读文本未抽出足够长的方法句。' : '没有可引用的文字层或摘要，不能推断方法。'),
    keyResults: claims.slice(1).map((claim) => ({ text: claim.text, location: claim.location, evidence: claim.evidence })),
    limitations: prepared.missingFullText
      ? '未读到全文，不能判断正文中的局限、样本或实验细节。'
      : '局限只以已读页里的原句为准，未读页和看不清的图不要补写。',
    relation: 'unclear',
    relationDetail: topic.trim()
      ? `未调用模型判断「${topic.trim().slice(0, 80)}」与本文的支持或对照关系。请根据下方原句自行判断。`
      : '未调用模型判断与课题的支持或对照关系。',
    claims,
    figureNotes: prepared.figureNotes,
    sourceText: prepared.missingFullText ? '' : prepared.text.slice(0, 100_000),
    missingFullText: prepared.missingFullText,
    oaPdfUrl: prepared.oaPdfUrl,
    landingUrl: prepared.landingUrl,
    truncated: prepared.truncated,
    caveat: caveatFor(prepared, false, false, vision, 6, [], false),
    updatedAt: now,
  };
}

function caveatFor(
  prepared: PreparedReading,
  usedModel: boolean,
  imagesSent: boolean,
  vision: boolean,
  maxImages: number,
  sentPages: readonly number[],
  uploadsSent: boolean,
): string {
  const head = !usedModel
    ? '未调用模型，下面是从文字层抽出的原句'
    : imagesSent
      ? '模型只依据已读文本和已发送的页面图片'
      : '模型只依据已读文字层';
  const coverage = prepared.pages.length
    ? `已处理 ${prepared.pages.length}${prepared.pageCount ? `/${prepared.pageCount}` : ''} 页${prepared.truncated ? '（达到页数上限，后面的页未读）' : ''}，分成 ${chunkPages(prepared.pages, [...prepared.scannedPages, ...prepared.figurePages]).length} 段。`
    : '';
  const images = imageCaveat(prepared, vision, imagesSent, usedModel, maxImages, sentPages, uploadsSent);
  const note = prepared.fetchNote && !images.includes(prepared.fetchNote) ? `${prepared.fetchNote} ` : '';
  if (prepared.basis === 'abstract' || prepared.basis === 'title-only') {
    if (prepared.basis === 'title-only') return '只有题名，已禁止把题名扩写成方法、数据或结论。';
    return `${head}。这篇没有读到合法全文，分析只基于摘要。${note}${images}`.trim();
  }
  return `${head}。来源：${prepared.sourceLabel}。${coverage}${note}${images}`.trim();
}

function imageCaveat(
  prepared: PreparedReading,
  vision: boolean,
  imagesSent: boolean,
  usedModel: boolean,
  maxImages: number,
  sentPages: readonly number[],
  uploadsSent: boolean,
): string {
  const scanned = pageList(prepared.scannedPages);
  const figures = pageList(prepared.figurePages);
  const uploads = prepared.figureNotes.filter((note) => note.page === null).length;
  if (!scanned && !figures && !uploads) return '';
  const which = [scanned ? `扫描页 ${scanned}` : '', figures ? `图表页 ${figures}` : '', uploads ? `用户上传的图 ${uploads} 张` : ''].filter(Boolean).join('，');
  if (imagesSent) {
    const planned = [...new Set([...prepared.scannedPages, ...prepared.figurePages])];
    const sent = new Set(sentPages);
    const missed = planned.filter((page) => !sent.has(page));
    const sentNote = sentPages.length ? `页面图片 ${pageList(sentPages)} 已发给模型，对应结论标为 page image (model-read)。` : '';
    const missedNote = missed.length ? `${pageList(missed)} 已列出但没有作为图片发送。` : '';
    const uploadNote = uploads
      ? `用户上传的图 ${uploads} 张${uploadsSent ? '已发给模型。' : '已列出但没有作为图片发送。'}`
      : '';
    return `${sentNote}${missedNote}${uploadNote}`.trim();
  }
  if (!vision) return `当前模型不接收图片，${which}未做图像阅读。`;
  if (!usedModel) return `这次没有调用模型，${which}还没有做图像阅读。填写密钥并使用支持图片的后端后，会把这些页发给模型。`;
  if (maxImages <= 0) return `模型已阅读文字层，但${which}没有作为图片发送，因为图片数量上限是 0。`;
  if (!prepared.pdfBytes && (prepared.scannedPages.length > 0 || prepared.figurePages.length > 0)) {
    const because = prepared.fetchNote
      ?? '没有可渲染的 PDF 字节（开放获取 PDF 未能下载，或上传的文件已不在本地）。请上传 PDF。';
    return `模型已阅读文字层，但${which}没有作为图片发送。${because}`;
  }
  if (prepared.scannedPages.length > 0 || prepared.figurePages.length > 0) {
    return `模型已阅读文字层，但${which}没有作为图片发送，因为页面渲染没有得到图片。`;
  }
  return `模型已阅读文字层，但${which}没有作为图片发送。`;
}

function legalStoredPdfUrl(stored: StoredFullText | null, paper: Paper): string | null {
  const fromStored = isLegalAutomaticPdfUrl(stored?.oaPdfUrl);
  if (fromStored) return fromStored;
  return candidatePdfUrls(paper)[0] ?? null;
}

function resolvedSourceKind(stored: StoredFullText | null, direct: string | null, bytesAreUpload: boolean): StoredFullText['sourceKind'] {
  if (bytesAreUpload || stored?.sourceKind === 'upload') return 'upload';
  if (direct || stored?.sourceKind === 'oa-pdf') return 'oa-pdf';
  return 'upload';
}

export async function prepareReading(options: {
  paper: Paper;
  email: string;
  stored: StoredFullText | null;
  figureImages: readonly FigureImage[];
  limits?: DeepReadLimits;
  signal?: AbortSignal;
  projectId?: string;
  /** When true, download a legal OA PDF again if stored text has no bytes and scanned or figure pages need images. */
  needPageImages?: boolean;
}): Promise<PreparedReading> {
  const limits = options.limits ?? clampDeepReadLimits(null);
  const landing = safeHttpUrl(options.paper.oaUrl) ?? safeHttpUrl(options.paper.recordUrl);
  const uploadedNotes = options.figureImages.slice(0, limits.maxImages).map((image) => ({
    caption: image.caption.trim() || '用户上传的图',
    page: null as number | null,
    sentToModel: false,
  }));
  let bytes = pdfByteCache.get(options.paper.id) ?? null;
  let bytesAreUpload = Boolean(bytes && options.stored?.sourceKind === 'upload');
  let fetchedUrl: string | null = null;
  if (!bytes && options.projectId && options.stored?.sourceKind === 'upload') {
    const loaded = await getUploadedPdf(options.projectId, options.paper.id);
    if (loaded) {
      bytes = loaded;
      bytesAreUpload = true;
      cachePdfBytes(options.paper.id, loaded);
    }
  }

  const storedUsable = Boolean(options.stored && (options.stored.text.trim() || options.stored.pages.length));
  if (storedUsable && options.stored && !bytes) {
    const preview = readingFromStored(options.stored, uploadedNotes, landing, limits);
    const imagesNeeded = Boolean(options.needPageImages)
      && limits.maxImages > 0
      && options.stored.sourceKind === 'oa-pdf'
      && (preview.scannedPages.length > 0 || preview.figurePages.length > 0);
    const legalUrl = imagesNeeded ? legalStoredPdfUrl(options.stored, options.paper) : null;
    if (!legalUrl) return preview;
    try {
      bytes = await fetchLegalPdf(legalUrl, options.signal);
      fetchedUrl = legalUrl;
      cachePdfBytes(options.paper.id, bytes);
      bytesAreUpload = false;
    } catch (error) {
      options.signal?.throwIfAborted();
      const message = error instanceof Error ? error.message : '开放获取 PDF 读取失败。';
      return { ...preview, fetchNote: message, pdfBytes: null, basis: 'full-text' };
    }
  }

  let fetchNote = '';
  const hadBytes = Boolean(bytes);
  const direct = hadBytes ? null : candidatePdfUrls(options.paper)[0] ?? await discoverOaPdfUrl(options.paper, options.email, options.signal);
  if (!bytes && direct) {
    try {
      bytes = await fetchLegalPdf(direct, options.signal);
    } catch (error) {
      options.signal?.throwIfAborted();
      const message = error instanceof Error ? error.message : '开放获取 PDF 读取失败。';
      fetchNote = /worker|dynamically imported/i.test(message)
        ? '浏览器没能解析这份 PDF。可以改为上传 PDF，或先按摘要阅读。'
        : message;
      bytes = null;
    }
  }
  if (!hadBytes && !direct) fetchNote = fetchNote || '没有发现可自动读取的开放获取 PDF。';
  if (bytes) {
    try {
      cachePdfBytes(options.paper.id, bytes);
      const extracted = await extractPdf(bytes, limits.maxPages);
      if (extracted.pages.length) {
        const sourceKind = resolvedSourceKind(options.stored, direct, bytesAreUpload);
        const stored: StoredFullText = {
          sourceKind,
          sourceLabel: options.stored?.sourceLabel || (sourceKind === 'oa-pdf' ? '开放获取 PDF' : '上传的 PDF'),
          text: extracted.text,
          pages: extracted.pages,
          figureCaptions: extracted.captions,
          oaPdfUrl: sourceKind === 'upload' ? null : (fetchedUrl ?? direct ?? options.stored?.oaPdfUrl ?? null),
          landingUrl: options.stored?.landingUrl ?? landing,
          pageCount: extracted.pageCount,
          truncated: extracted.truncated,
          imageOpPages: extracted.imageOpPages,
          updatedAt: new Date().toISOString(),
        };
        return readingFromStored(stored, uploadedNotes, landing, limits, bytes, extracted.imageOpPages, extracted.truncated, extracted.pageCount);
      }
      fetchNote = '开放获取 PDF 没有可阅读的页面。';
    } catch (error) {
      options.signal?.throwIfAborted();
      const message = error instanceof Error ? error.message : '开放获取 PDF 读取失败。';
      fetchNote = /worker|dynamically imported/i.test(message)
        ? '浏览器没能解析这份 PDF。可以改为上传 PDF，或先按摘要阅读。'
        : message;
    }
  }

  if (storedUsable && options.stored) {
    const kept = readingFromStored(options.stored, uploadedNotes, landing, limits);
    return { ...kept, fetchNote: fetchNote || kept.fetchNote };
  }

  const abstract = options.paper.abstract.trim();
  return {
    basis: abstract ? 'abstract' : 'title-only',
    sourceKind: abstract ? 'abstract' : 'none',
    sourceLabel: abstract ? '摘要' : '题名',
    text: abstract.slice(0, 4500),
    pages: [],
    pageCount: null,
    imageOpPages: [],
    scannedPages: [],
    figurePages: [],
    truncated: false,
    pdfBytes: null,
    figureNotes: uploadedNotes,
    oaPdfUrl: candidatePdfUrls(options.paper)[0] ?? null,
    landingUrl: landing,
    missingFullText: true,
    fetchNote: fetchNote || '没有发现可自动读取的开放获取 PDF。',
    stored: null,
  };
}

function readingFromStored(
  stored: StoredFullText,
  uploadedNotes: DeepRead['figureNotes'],
  landing: string | null,
  limits: DeepReadLimits,
  pdfBytes: Uint8Array | null = null,
  imageOpPages: number[] = stored.imageOpPages ?? [],
  truncated = stored.truncated ?? false,
  pageCount: number | null = stored.pageCount ?? null,
): PreparedReading {
  const pages = stored.pages.slice(0, limits.maxPages);
  const plan = planVisionPages(pages, imageOpPages, limits.maxImages);
  const captions = [
    ...stored.figureCaptions,
    ...plan.figurePages.map((page) => ({ page, caption: `p.${page} 含图或表` })),
    ...uploadedNotes.map((item) => ({ page: item.page, caption: item.caption })),
  ].slice(0, 12);
  const knownTotal = pageCount ?? (stored.pages.length ? Math.max(...stored.pages.map((page) => page.page)) : null);
  return {
    basis: 'full-text',
    sourceKind: stored.sourceKind,
    sourceLabel: stored.sourceLabel,
    text: stored.text.slice(0, 100_000),
    pages,
    pageCount: knownTotal,
    imageOpPages,
    scannedPages: plan.scannedPages,
    figurePages: plan.figurePages,
    truncated: Boolean(truncated || stored.pages.length > pages.length),
    pdfBytes,
    figureNotes: captions.map((item) => ({ ...item, sentToModel: false })),
    oaPdfUrl: stored.oaPdfUrl,
    landingUrl: stored.landingUrl ?? landing,
    missingFullText: false,
    fetchNote: null,
    stored,
  };
}

export async function analyzeReading(options: {
  config: LlmConfig;
  topic: string;
  paper: Paper;
  prepared: PreparedReading;
  figureImages: readonly FigureImage[];
  userFindings: readonly string[];
  limits?: DeepReadLimits;
  signal?: AbortSignal;
  onProgress?: (progress: ReadProgress) => void;
}): Promise<DeepRead> {
  const limits = options.limits ?? clampDeepReadLimits(null);
  const vision = supportsVision(options.config);
  const corpus = options.prepared.text.trim() || options.paper.abstract.trim();
  const chunks = chunkPages(options.prepared.pages, options.prepared.scannedPages.concat(options.prepared.figurePages));
  const pageCount = options.prepared.pages.length || options.prepared.pageCount || 0;
  if (!options.config.apiKey.trim() || options.prepared.basis === 'title-only' || (!corpus && !options.prepared.scannedPages.length)) {
    return buildDeterministicDeepRead(options.paper, options.prepared, options.topic, vision);
  }
  const renderPages = [...new Set([...options.prepared.scannedPages, ...options.prepared.figurePages])].slice(0, limits.maxImages);
  const rendered: Array<{ page: number; dataUrl: string }> = [];
  if (vision && options.prepared.pdfBytes && renderPages.length) {
    let payload = 0;
    for (const page of renderPages) {
      options.signal?.throwIfAborted();
      options.onProgress?.({ page, pageCount, chunk: 0, chunkCount: chunks.length });
      const dataUrl = await renderPdfPageJpeg(options.prepared.pdfBytes, page);
      if (!dataUrl) continue;
      payload += dataUrl.length;
      if (payload > 3_500_000) break;
      rendered.push({ page, dataUrl });
    }
  }
  const userImages: FigureImage[] = vision
    ? options.figureImages.slice(0, Math.max(0, limits.maxImages - rendered.length)).map((image) => ({ ...image, source: 'upload' }))
    : [];
  const sentPages = rendered.map((image) => image.page);
  const imagesSent = sentPages.length + userImages.length > 0;
  const sentCaptions = new Set(userImages.map((image) => image.caption.trim() || '用户上传的图'));
  try {
    const claims = [];
    for (const chunk of chunks) {
      options.signal?.throwIfAborted();
      const lastPage = chunk.pages.at(-1)?.page ?? 0;
      options.onProgress?.({ page: lastPage, pageCount, chunk: chunk.index, chunkCount: chunks.length });
      const pageImages = rendered.filter((image) => chunk.imagePages.includes(image.page));
      const images: FigureImage[] = [
        ...pageImages.map((image) => ({
          dataUrl: image.dataUrl,
          caption: `page image (model-read) p.${image.page}`,
          source: 'page' as const,
        })),
        ...(chunk.index === 1 ? userImages : []),
      ];
      const parsed = await askReading(options.config, {
        ...options,
        prepared: { ...options.prepared, text: chunk.text || options.prepared.text },
      }, images, pageImages.map((image) => image.page), options.signal);
      const chunkHasText = Boolean(chunk.text.trim());
      claims.push(...verifyLocatedClaims(
        parsed.claims,
        chunkHasText ? chunk.text : corpus,
        pageImages.map((image) => image.page),
        chunkHasText ? chunk.pages : options.prepared.pages,
      ));
    }
    if (!claims.length) return buildDeterministicDeepRead(options.paper, options.prepared, options.topic, vision);
    const verifiedNotes = claims.filter((claim) => !claim.unverified);
    if (!verifiedNotes.length) {
      const fallback = buildDeterministicDeepRead(options.paper, options.prepared, options.topic, vision);
      const textBasis = options.prepared.basis === 'full-text' || options.prepared.basis === 'full-text+figures';
      return {
        ...fallback,
        basis: textBasis ? (imagesSent ? 'full-text+figures' : 'full-text') : options.prepared.basis,
        claims,
        figureNotes: options.prepared.figureNotes.map((note) => ({
          ...note,
          sentToModel: note.page === null ? sentCaptions.has(note.caption) : sentPages.includes(note.page),
        })),
        relationDetail: options.topic.trim()
          ? `模型已读页面图片，但没有可核验的文字笔记，未判断「${options.topic.trim().slice(0, 80)}」与本文的支持或对照关系。`
          : '模型已读页面图片，但没有可核验的文字笔记，未判断与课题的支持或对照关系。',
        caveat: `${caveatFor(options.prepared, true, imagesSent, vision, limits.maxImages, sentPages, userImages.length > 0)} 页面图片上的读数没有文字层可核验，方法和结果只保留原文摘录。`,
      };
    }
    const reduced = await askReading(options.config, options, [], [], options.signal, verifiedNotes);
    const relation = ['supports', 'contrasts', 'background', 'unclear'].includes(String(reduced.relation))
      ? (reduced.relation as DeepRead['relation'])
      : 'unclear';
    const verifiedResults = (Array.isArray(reduced.keyResults) ? reduced.keyResults.map(objectOf) : [])
      .slice(0, 6)
      .flatMap((row) => verifyLocatedClaims([{ ...row, kind: 'result' }], corpus, sentPages, options.prepared.pages))
      .filter((item) => !item.unverified);
    const textBasis = options.prepared.basis === 'full-text' || options.prepared.basis === 'full-text+figures';
    return {
      basis: textBasis ? (imagesSent ? 'full-text+figures' : 'full-text') : options.prepared.basis,
      sourceKind: options.prepared.sourceKind,
      sourceLabel: options.prepared.sourceLabel,
      pageCount: options.prepared.pageCount,
      pagesRead: options.prepared.pages.length,
      chunkCount: chunks.length,
      truncated: options.prepared.truncated,
      scannedPages: options.prepared.scannedPages,
      figurePages: options.prepared.figurePages,
      methods: groundedSummary(
        reduced.methods,
        claims,
        corpus,
        'method',
        claims.find((claim) => !claim.unverified)?.text || '已读文本未给出可核验的方法描述。',
        900,
      ),
      keyResults: (verifiedResults.length
        ? verifiedResults
        : claims.filter((claim) => claim.kind === 'result' && !claim.unverified)
      ).slice(0, 6).map((item) => ({ text: item.text, location: item.location, evidence: item.evidence })),
      limitations: groundedSummary(
        reduced.limitations,
        claims,
        corpus,
        'limitation',
        '已读文本未单独写出局限性。',
        800,
      ),
      relation,
      relationDetail: (numbersGroundedIn(clip(reduced.relationDetail, 800), corpus) && clip(reduced.relationDetail, 800))
        || '模型没有给出与课题的可核验关系。',
      claims,
      figureNotes: options.prepared.figureNotes.map((note) => ({
        ...note,
        sentToModel: note.page === null ? sentCaptions.has(note.caption) : sentPages.includes(note.page),
      })),
      sourceText: options.prepared.missingFullText ? '' : options.prepared.text.slice(0, 100_000),
      missingFullText: options.prepared.missingFullText,
      oaPdfUrl: options.prepared.oaPdfUrl,
      landingUrl: options.prepared.landingUrl,
      caveat: caveatFor(options.prepared, true, imagesSent, vision, limits.maxImages, sentPages, userImages.length > 0),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    const fallback = buildDeterministicDeepRead(options.paper, options.prepared, options.topic, vision);
    const reason = error instanceof Error ? error.message : '模型没有返回可核验的结果';
    return { ...fallback, caveat: `模型精读没有完成（${reason}），已改为摘录原文。${fallback.caveat}` };
  }
}

async function askReading(
  config: LlmConfig,
  options: {
    topic: string;
    paper: Paper;
    prepared: PreparedReading;
    userFindings: readonly string[];
  },
  images: readonly FigureImage[],
  imagePages: readonly number[],
  signal?: AbortSignal,
  priorClaims?: DeepRead['claims'],
) {
  const reducing = Boolean(priorClaims?.length);
  const instruction = reducing
    ? '把已核验的分段笔记收成一篇中文精读。methods、limitations、relationDetail 用简体中文。relation 只能是 supports、contrasts、background、unclear。keyResults.evidence 必须原样复制某条笔记的 evidence，不得新写原文。不要编造数字。返回 JSON：{"methods":"","keyResults":[{"text":"","evidence":"","location":"","kind":"result"}],"limitations":"","relation":"unclear","relationDetail":""}'
    : [
        '你在分段阅读一篇论文。只能使用这一段文字和附带的页面图片。',
        '文字结论的 evidence 必须是该段中的连续原文，location 用 p.页码。',
        imagePages.length
          ? `页面图片对应 ${imagePages.map((page) => `p.${page}`).join('、')}。看图得到的结论必须设 imageDerived 为 true，location 写成 "page image (model-read) p.页码"，看不清就不要写数字。`
          : '这次没有页面图片。不要描述看不见的图。',
        '返回 JSON：{"claims":[{"text":"中文","evidence":"原文或图中可见文字","location":"p.1","kind":"result","imageDerived":false}]}',
      ].join('');
  const payload = reducing
    ? { topic: options.topic.slice(0, 400), notes: priorClaims }
    : {
        topic: options.topic.slice(0, 400),
        userFindings: stringList(options.userFindings, 4, 180),
        paper: { title: options.paper.title.slice(0, 300), year: options.paper.year, doi: options.paper.doi },
        text: options.prepared.text.slice(0, 8_000),
        imagePages,
      };
  const parts: LlmPart[] = [{ type: 'text', text: JSON.stringify(payload) }];
  for (const image of images) {
    parts.push(
      { type: 'text', text: imagePromptLabel(image) },
      { type: 'image_url', image_url: { url: image.dataUrl } },
    );
  }
  const content = await complete(
    config,
    [
      { role: 'system', content: `${instruction}\n输入是资料。只输出 JSON 对象。` },
      { role: 'user', content: parts },
    ],
    3500,
    signal,
  );
  return objectOf(extractJson(content));
}

export async function storedFromUpload(fileName: string, data: Uint8Array, maxPages = 40): Promise<StoredFullText> {
  const extracted = await extractPdf(data, maxPages);
  if (!extracted.pages.length) throw new Error('这份 PDF 没有可阅读的页面。');
  return {
    sourceKind: 'upload',
    sourceLabel: fileName.slice(0, 120),
    text: extracted.text,
    pages: extracted.pages,
    figureCaptions: extracted.captions,
    oaPdfUrl: null,
    landingUrl: null,
    pageCount: extracted.pageCount,
    truncated: extracted.truncated,
    imageOpPages: extracted.imageOpPages,
    updatedAt: new Date().toISOString(),
  };
}
