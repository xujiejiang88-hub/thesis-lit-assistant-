import type { DeepRead, Paper, ReadBasis, StoredFullText } from '../types';
import {
  chunkPages,
  clampDeepReadLimits,
  type DeepReadLimits,
  pageList,
  planVisionPages,
  spreadPageSentences,
  verifyLocatedClaims,
} from './deepReadPlan';
import { candidatePdfUrls, discoverOaPdfUrl, fetchLegalPdf } from './fullText';
import { complete, type LlmPart } from './llm';
import { clip, extractJson, objectOf, stringList } from './llmJson';
import { extractPdf, renderPdfPageJpeg, type PdfPageText } from './pdfExtract';
import { supportsVision, type LlmConfig } from './providers';
import { safeHttpUrl } from './text';

export { verifyLocatedClaims };

export interface FigureImage {
  dataUrl: string;
  caption: string;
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

export function readingSummary(read: DeepRead | undefined): string {
  if (!read) return '未做深度阅读，下游只应使用题录与摘要。';
  if (read.basis === 'full-text+figures') return `已读全文并处理图表（${read.sourceLabel}）。`;
  if (read.basis === 'full-text') return `已读合法全文节选（${read.sourceLabel}），未发送图片。`;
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
    caveat: caveatFor(prepared, false, false, vision),
    updatedAt: now,
  };
}

function caveatFor(prepared: PreparedReading, usedModel: boolean, imagesSent: boolean, vision: boolean): string {
  const head = usedModel ? '模型只依据已读文本和已发送的页面图片' : '未调用模型，下面是从文字层抽出的原句';
  const coverage = prepared.pages.length
    ? `已处理 ${prepared.pages.length}${prepared.pageCount ? `/${prepared.pageCount}` : ''} 页${prepared.truncated ? '（达到页数上限，后面的页未读）' : ''}，分成 ${chunkPages(prepared.pages, prepared.figurePages).length} 段。`
    : '';
  const images = imageCaveat(prepared, vision, imagesSent);
  if (prepared.basis === 'abstract') {
    return `${head}。这篇没有读到合法全文，分析只基于摘要。${prepared.fetchNote ?? ''} ${images}`.trim();
  }
  if (prepared.basis === 'title-only') return '只有题名，已禁止把题名扩写成方法、数据或结论。';
  return `${head}。来源：${prepared.sourceLabel}。${coverage}${images}`.trim();
}

function imageCaveat(prepared: PreparedReading, vision: boolean, imagesSent: boolean): string {
  const scanned = pageList(prepared.scannedPages);
  const figures = pageList(prepared.figurePages);
  if (!scanned && !figures) return '';
  const which = [scanned ? `扫描页 ${scanned}` : '', figures ? `图表页 ${figures}` : ''].filter(Boolean).join('，');
  if (imagesSent) return `${which}已渲染成图片发给模型，对应结论标为 page image (model-read)。`;
  if (!vision) return `当前模型不接收图片，${which}未做图像阅读。`;
  return `这次没有调用模型，${which}还没有做图像阅读。填写密钥并使用支持图片的后端后，会把这些页发给模型。`;
}

export async function prepareReading(options: {
  paper: Paper;
  email: string;
  stored: StoredFullText | null;
  figureImages: readonly FigureImage[];
  limits?: DeepReadLimits;
  signal?: AbortSignal;
}): Promise<PreparedReading> {
  const limits = options.limits ?? clampDeepReadLimits(null);
  const landing = safeHttpUrl(options.paper.oaUrl) ?? safeHttpUrl(options.paper.recordUrl);
  const uploadedNotes = options.figureImages.slice(0, limits.maxImages).map((image) => ({
    caption: image.caption.trim() || '用户上传的图',
    page: null as number | null,
    sentToModel: false,
  }));
  const cached = pdfByteCache.get(options.paper.id) ?? null;
  if (options.stored && (options.stored.text.trim() || options.stored.pages.length) && !cached) {
    return readingFromStored(options.stored, uploadedNotes, landing, limits);
  }

  let fetchNote = '';
  const direct = cached ? null : candidatePdfUrls(options.paper)[0] ?? await discoverOaPdfUrl(options.paper, options.email, options.signal);
  const bytes = cached ?? (direct ? await fetchLegalPdf(direct, options.signal).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : '开放获取 PDF 读取失败。';
    fetchNote = /worker|dynamically imported/i.test(message)
      ? '浏览器没能解析这份 PDF。可以改为上传 PDF，或先按摘要阅读。'
      : message;
    return null;
  }) : null);
  if (!cached && !direct) fetchNote = '没有发现可自动读取的开放获取 PDF。';
  if (bytes) {
    try {
      cachePdfBytes(options.paper.id, bytes);
      const extracted = await extractPdf(bytes, limits.maxPages);
      if (extracted.pages.length) {
        const stored: StoredFullText = {
          sourceKind: cached && options.stored?.sourceKind === 'upload' ? 'upload' : direct ? 'oa-pdf' : options.stored?.sourceKind ?? 'upload',
          sourceLabel: options.stored?.sourceLabel || (direct ? '开放获取 PDF' : '上传的 PDF'),
          text: extracted.text,
          pages: extracted.pages,
          figureCaptions: extracted.captions,
          oaPdfUrl: direct,
          landingUrl: landing,
          updatedAt: new Date().toISOString(),
        };
        return readingFromStored(stored, uploadedNotes, landing, limits, bytes, extracted.imageOpPages, extracted.truncated, extracted.pageCount);
      }
      fetchNote = '开放获取 PDF 没有可阅读的页面。';
    } catch (error) {
      const message = error instanceof Error ? error.message : '开放获取 PDF 读取失败。';
      fetchNote = /worker|dynamically imported/i.test(message)
        ? '浏览器没能解析这份 PDF。可以改为上传 PDF，或先按摘要阅读。'
        : message;
    }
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
  imageOpPages: number[] = [],
  truncated = false,
  pageCount: number | null = null,
): PreparedReading {
  const pages = stored.pages.slice(0, limits.maxPages);
  const plan = planVisionPages(pages, imageOpPages, limits.maxImages);
  const captions = [
    ...stored.figureCaptions,
    ...plan.figurePages.map((page) => ({ page, caption: `p.${page} 含图或表` })),
    ...uploadedNotes.map((item) => ({ page: item.page, caption: item.caption })),
  ].slice(0, 12);
  const hasFigures = plan.figurePages.length > 0 || plan.scannedPages.length > 0 || uploadedNotes.length > 0;
  return {
    basis: hasFigures ? 'full-text+figures' : 'full-text',
    sourceKind: stored.sourceKind,
    sourceLabel: stored.sourceLabel,
    text: stored.text.slice(0, 100_000),
    pages,
    pageCount: pageCount ?? (pages.length ? Math.max(...pages.map((page) => page.page)) : null),
    imageOpPages,
    scannedPages: plan.scannedPages,
    figurePages: plan.figurePages,
    truncated,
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
  const userImages = vision ? options.figureImages.slice(0, Math.max(0, limits.maxImages - rendered.length)) : [];
  const imagesSent = rendered.length + userImages.length > 0;
  try {
    const claims = [];
    for (const chunk of chunks) {
      options.signal?.throwIfAborted();
      const lastPage = chunk.pages.at(-1)?.page ?? 0;
      options.onProgress?.({ page: lastPage, pageCount, chunk: chunk.index, chunkCount: chunks.length });
      const pageImages = rendered.filter((image) => chunk.imagePages.includes(image.page));
      const images = [
        ...pageImages.map((image) => ({
          dataUrl: image.dataUrl,
          caption: `page image (model-read) p.${image.page}`,
        })),
        ...(chunk.index === 1 ? userImages : []),
      ];
      const parsed = await askReading(options.config, {
        ...options,
        prepared: { ...options.prepared, text: chunk.text || options.prepared.text },
      }, images, pageImages.map((image) => image.page), options.signal);
      claims.push(...verifyLocatedClaims(parsed.claims, chunk.text || corpus, pageImages.map((image) => image.page)));
    }
    if (!claims.length) return buildDeterministicDeepRead(options.paper, options.prepared, options.topic, vision);
    const reduced = await askReading(options.config, options, [], [], options.signal, claims);
    const relation = ['supports', 'contrasts', 'background', 'unclear'].includes(String(reduced.relation))
      ? (reduced.relation as DeepRead['relation'])
      : 'unclear';
    const verifiedResults = (Array.isArray(reduced.keyResults) ? reduced.keyResults.map(objectOf) : [])
      .slice(0, 6)
      .flatMap((row) => verifyLocatedClaims([{ ...row, kind: 'result' }], corpus, renderPages));
    return {
      basis: imagesSent || options.prepared.figurePages.length || options.prepared.scannedPages.length ? 'full-text+figures' : options.prepared.basis,
      sourceKind: options.prepared.sourceKind,
      sourceLabel: options.prepared.sourceLabel,
      pageCount: options.prepared.pageCount,
      pagesRead: options.prepared.pages.length,
      chunkCount: chunks.length,
      scannedPages: options.prepared.scannedPages,
      figurePages: options.prepared.figurePages,
      methods: clip(reduced.methods, 900) || claims[0]?.text || '已读文本未给出可核验的方法描述。',
      keyResults: verifiedResults.map((item) => ({ text: item.text, location: item.location, evidence: item.evidence })),
      limitations: clip(reduced.limitations, 800) || '已读文本未单独写出局限性。',
      relation,
      relationDetail: clip(reduced.relationDetail, 800) || '模型没有给出与课题的可核验关系。',
      claims,
      figureNotes: options.prepared.figureNotes.map((note) => ({
        ...note,
        sentToModel: imagesSent && (note.page === null || renderPages.includes(note.page)),
      })),
      sourceText: options.prepared.missingFullText ? '' : options.prepared.text.slice(0, 100_000),
      missingFullText: options.prepared.missingFullText,
      oaPdfUrl: options.prepared.oaPdfUrl,
      landingUrl: options.prepared.landingUrl,
      caveat: caveatFor(options.prepared, true, imagesSent, vision),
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
      { type: 'text', text: `用户上传的图：${image.caption || '无图注'}` },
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
    updatedAt: new Date().toISOString(),
  };
}
