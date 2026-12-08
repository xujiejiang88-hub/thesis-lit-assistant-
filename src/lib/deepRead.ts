import type { DeepRead, LocatedClaim, Paper, ReadBasis, StoredFullText } from '../types';
import { candidatePdfUrls, discoverOaPdfUrl, fetchLegalPdf } from './fullText';
import { complete, type LlmPart } from './llm';
import { clip, extractJson, objectOf, stringList } from './llmJson';
import { extractPdf } from './pdfExtract';
import { supportsVision, type LlmConfig } from './providers';
import { safeHttpUrl } from './text';

export interface FigureImage {
  dataUrl: string;
  caption: string;
}

export interface PreparedReading {
  basis: ReadBasis;
  sourceKind: DeepRead['sourceKind'];
  sourceLabel: string;
  text: string;
  pageCount: number | null;
  figureNotes: DeepRead['figureNotes'];
  oaPdfUrl: string | null;
  landingUrl: string | null;
  missingFullText: boolean;
  fetchNote: string | null;
  stored: StoredFullText | null;
}

const CLAIM_KINDS = new Set<LocatedClaim['kind']>(['method', 'result', 'limitation', 'support', 'contrast']);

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

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.。；;])\s+/)
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter((item) => item.length >= 24 && item.length <= 320);
}

export function buildDeterministicDeepRead(paper: Paper, prepared: PreparedReading, topic: string): DeepRead {
  const now = new Date().toISOString();
  const corpus = prepared.text.trim() || paper.abstract.trim();
  const picked = sentences(corpus).slice(0, 4);
  const locationFor = (sentence: string) => {
    const marked = prepared.text.split('\n').find((line) => line.includes(sentence.slice(0, 40)));
    const page = marked?.match(/^\[p\.(\d+)\]/);
    return page ? `p.${page[1]}` : prepared.basis === 'abstract' || !prepared.text.trim() ? '摘要' : '已读节选';
  };
  const claims: LocatedClaim[] = picked.map((sentence, index) => ({
    text: sentence,
    evidence: sentence,
    location: locationFor(sentence),
    kind: index === 0 ? 'method' : 'result',
  }));
  const caveat = caveatFor(prepared, false);
  return {
    basis: prepared.basis,
    sourceKind: prepared.sourceKind,
    sourceLabel: prepared.sourceLabel,
    pageCount: prepared.pageCount,
    methods: claims[0]?.text || (corpus ? '已读文本未抽出足够长的方法句。' : '没有可引用的摘要或全文，不能推断方法。'),
    keyResults: claims.slice(1).map((claim) => ({ text: claim.text, location: claim.location, evidence: claim.evidence })),
    limitations: prepared.missingFullText
      ? '未读到全文，不能判断正文中的局限、样本或实验细节。'
      : '以下摘录未覆盖全文，局限以已读页中的原句为准，未读到的部分不要补写。',
    relation: 'unclear',
    relationDetail: topic.trim()
      ? `未调用模型判断「${topic.trim().slice(0, 80)}」与本文的支持或对照关系。请根据下方原句自行判断。`
      : '未调用模型判断与课题的支持或对照关系。',
    claims,
    figureNotes: prepared.figureNotes,
    sourceText: prepared.missingFullText ? '' : prepared.text.slice(0, 12_000),
    missingFullText: prepared.missingFullText,
    oaPdfUrl: prepared.oaPdfUrl,
    landingUrl: prepared.landingUrl,
    caveat,
    updatedAt: now,
  };
}

function caveatFor(prepared: PreparedReading, usedModel: boolean, imagesSent = false): string {
  const head = usedModel ? '模型只允许依据下面已读到的文本' : '未调用模型，下面是从已读文本抽出的原句';
  if (prepared.basis === 'full-text+figures') {
    return imagesSent
      ? `${head}。已发送你上传的图，并附有页码。图中看不清的数字没有补写。`
      : `${head}。已抽出图注，但当前模型不接收图片，图像本身没有发送。`;
  }
  if (prepared.basis === 'full-text') {
    return `${head}。来源：${prepared.sourceLabel}。这是节选不是逐页全文，写进论文前请对照页码核验。`;
  }
  if (prepared.basis === 'abstract') {
    return `${head}。这篇没有读到合法全文，分析只基于摘要。${prepared.fetchNote ? prepared.fetchNote : ''}`;
  }
  return '只有题名，已禁止把题名扩写成方法、数据或结论。';
}

export function verifyLocatedClaims(value: unknown, corpus: string): LocatedClaim[] {
  const haystack = corpus.replace(/\s+/g, ' ');
  const rows = Array.isArray(value) ? value.map(objectOf) : [];
  const claims: LocatedClaim[] = [];
  for (const row of rows) {
    const evidence = clip(row.evidence, 400).replace(/\s+/g, ' ').trim();
    const text = clip(row.text, 500);
    const location = clip(row.location, 40);
    const kind = CLAIM_KINDS.has(row.kind as LocatedClaim['kind']) ? (row.kind as LocatedClaim['kind']) : null;
    if (!text || !location || !kind || evidence.length < 12) continue;
    const index = haystack.toLowerCase().indexOf(evidence.toLowerCase());
    if (index < 0) continue;
    claims.push({ text, evidence: haystack.slice(index, index + evidence.length), location, kind });
    if (claims.length >= 8) break;
  }
  return claims;
}

export async function prepareReading(options: {
  paper: Paper;
  email: string;
  stored: StoredFullText | null;
  figureImages: readonly FigureImage[];
  signal?: AbortSignal;
}): Promise<PreparedReading> {
  const landing = safeHttpUrl(options.paper.oaUrl) ?? safeHttpUrl(options.paper.recordUrl);
  const figures = options.figureImages.slice(0, 2).map((image) => ({
    caption: image.caption.trim() || '用户上传的图',
    page: null,
    sentToModel: false,
  }));
  if (options.stored?.text.trim()) {
    const captions = [
      ...options.stored.figureCaptions,
      ...figures.map((item) => ({ page: item.page, caption: item.caption })),
    ].slice(0, 8);
    const hasFigures = captions.length > 0;
    return {
      basis: hasFigures ? 'full-text+figures' : 'full-text',
      sourceKind: options.stored.sourceKind,
      sourceLabel: options.stored.sourceLabel,
      text: options.stored.text.slice(0, 12_000),
      pageCount: options.stored.pages.length ? Math.max(...options.stored.pages.map((page) => page.page)) : null,
      figureNotes: captions.map((item) => ({ ...item, sentToModel: false })),
      oaPdfUrl: options.stored.oaPdfUrl,
      landingUrl: options.stored.landingUrl ?? landing,
      missingFullText: false,
      fetchNote: null,
      stored: options.stored,
    };
  }

  let fetchNote: string;
  const direct = candidatePdfUrls(options.paper)[0] ?? await discoverOaPdfUrl(options.paper, options.email, options.signal);
  if (direct) {
    try {
      const bytes = await fetchLegalPdf(direct, options.signal);
      const extracted = await extractPdf(bytes);
      if (extracted.text.trim()) {
        const stored: StoredFullText = {
          sourceKind: 'oa-pdf',
          sourceLabel: '开放获取 PDF',
          text: extracted.text.slice(0, 12_000),
          pages: extracted.pages,
          figureCaptions: extracted.captions,
          oaPdfUrl: direct,
          landingUrl: landing,
          updatedAt: new Date().toISOString(),
        };
        const captions = [...extracted.captions, ...figures.map((item) => ({ page: item.page, caption: item.caption }))].slice(0, 8);
        return {
          basis: captions.length ? 'full-text+figures' : 'full-text',
          sourceKind: 'oa-pdf',
          sourceLabel: stored.sourceLabel,
          text: stored.text,
          pageCount: extracted.pageCount,
          figureNotes: captions.map((item) => ({ ...item, sentToModel: false })),
          oaPdfUrl: direct,
          landingUrl: landing,
          missingFullText: false,
          fetchNote: null,
          stored,
        };
      }
      fetchNote = '开放获取 PDF 没有抽出可用文字。';
    } catch (error) {
      const message = error instanceof Error ? error.message : '开放获取 PDF 读取失败。';
      fetchNote = /worker|dynamically imported/i.test(message)
        ? '浏览器没能解析这份 PDF。可以改为上传 PDF，或先按摘要阅读。'
        : message;
    }
  } else {
    fetchNote = '没有发现可自动读取的开放获取 PDF。';
  }

  const abstract = options.paper.abstract.trim();
  return {
    basis: abstract ? 'abstract' : 'title-only',
    sourceKind: abstract ? 'abstract' : 'none',
    sourceLabel: abstract ? '摘要' : '题名',
    text: abstract ? abstract.slice(0, 4500) : '',
    pageCount: null,
    figureNotes: figures,
    oaPdfUrl: candidatePdfUrls(options.paper)[0] ?? null,
    landingUrl: landing,
    missingFullText: true,
    fetchNote,
    stored: null,
  };
}

export async function analyzeReading(options: {
  config: LlmConfig;
  topic: string;
  paper: Paper;
  prepared: PreparedReading;
  figureImages: readonly FigureImage[];
  userFindings: readonly string[];
  signal?: AbortSignal;
}): Promise<DeepRead> {
  const corpus = options.prepared.text.trim() || options.paper.abstract.trim();
  if (!options.config.apiKey.trim() || !corpus || options.prepared.basis === 'title-only') {
    return buildDeterministicDeepRead(options.paper, options.prepared, options.topic);
  }
  const vision = supportsVision(options.config);
  const images = vision ? options.figureImages.slice(0, 2) : [];
  const figureNotes = options.prepared.figureNotes.map((note) => ({
    ...note,
    sentToModel: images.length > 0,
  }));
  const prepared = { ...options.prepared, figureNotes, basis: images.length ? 'full-text+figures' as const : options.prepared.basis };
  try {
    const parsed = await askReading(options.config, options, images, options.signal);
    const claims = verifyLocatedClaims(parsed.claims, corpus);
    if (!claims.length && !clip(parsed.methods, 20)) {
      return buildDeterministicDeepRead(options.paper, prepared, options.topic);
    }
    const relation = ['supports', 'contrasts', 'background', 'unclear'].includes(String(parsed.relation))
      ? (parsed.relation as DeepRead['relation'])
      : 'unclear';
    return {
      basis: images.length && prepared.basis === 'full-text' ? 'full-text+figures' : prepared.basis,
      sourceKind: prepared.sourceKind,
      sourceLabel: prepared.sourceLabel,
      pageCount: prepared.pageCount,
      methods: clip(parsed.methods, 900) || '已读文本未给出可核验的方法描述。',
      keyResults: (Array.isArray(parsed.keyResults) ? parsed.keyResults.map(objectOf) : [])
        .slice(0, 5)
        .flatMap((row) => {
          const verified = verifyLocatedClaims([{ ...row, kind: 'result' }], corpus);
          return verified.map((item) => ({ text: item.text, location: item.location, evidence: item.evidence }));
        }),
      limitations: clip(parsed.limitations, 800) || '已读文本未单独写出局限性。',
      relation,
      relationDetail: clip(parsed.relationDetail, 800) || '模型没有给出与课题的可核验关系。',
      claims,
      figureNotes,
      sourceText: prepared.sourceKind === 'abstract' || prepared.sourceKind === 'none' ? '' : prepared.text.slice(0, 12_000),
      missingFullText: prepared.missingFullText,
      oaPdfUrl: prepared.oaPdfUrl,
      landingUrl: prepared.landingUrl,
      caveat: caveatFor(prepared, true, images.length > 0),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    const fallback = buildDeterministicDeepRead(options.paper, prepared, options.topic);
    return { ...fallback, caveat: `模型精读没有返回可核验的结果，已改为摘录原文。${fallback.caveat}` };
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
  signal?: AbortSignal,
) {
  const instruction = [
    '你在做中文毕业论文的单篇深度阅读。只能使用提供的已读文本、图注和图片。',
    '禁止编造未出现的数值、样品、页码或文献。每条结论必须带 evidence（已读文本中的连续原文短句，不得翻译或改写）和 location（p.页码、Fig.编号或“摘要”）。',
    'methods、limitations、relationDetail 用简体中文。relation 只能是 supports、contrasts、background、unclear。',
    images.length
      ? '附带的图片是用户上传的图。看不清就写明看不清，不要补数字。'
      : '当前没有发送图片。若只有图注，不要描述图中看不见的内容。',
    '返回 JSON：{"methods":"","keyResults":[{"text":"中文","evidence":"原文短句","location":"p.1","kind":"result"}],"limitations":"","relation":"unclear","relationDetail":"","claims":[{"text":"中文","evidence":"原文短句","location":"p.1","kind":"method"}]}',
  ].join('');
  const payload = {
    topic: options.topic.slice(0, 400),
    userFindings: stringList(options.userFindings, 4, 180),
    paper: {
      title: options.paper.title.slice(0, 300),
      year: options.paper.year,
      doi: options.paper.doi,
    },
    basis: options.prepared.basis,
    source: options.prepared.sourceLabel,
    text: options.prepared.text.slice(0, 8000),
    figureCaptions: options.prepared.figureNotes.map((note) => note.caption).slice(0, 6),
    vision: images.length > 0,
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

export async function storedFromUpload(fileName: string, data: Uint8Array): Promise<StoredFullText> {
  const extracted = await extractPdf(data);
  if (!extracted.text.trim()) throw new Error('这份 PDF 没有抽出文字。如果是扫描件，请换可复制文字的 PDF，或改用摘要。');
  return {
    sourceKind: 'upload',
    sourceLabel: fileName.slice(0, 120),
    text: extracted.text.slice(0, 12_000),
    pages: extracted.pages,
    figureCaptions: extracted.captions,
    oaPdfUrl: null,
    landingUrl: null,
    updatedAt: new Date().toISOString(),
  };
}
