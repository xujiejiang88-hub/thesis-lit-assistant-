import { askJson, LlmOutputError } from './llm';
import { clip, jsonNumber, objectOf, stringList } from './llmJson';
import { NO_ABSTRACT_CAVEAT } from './literatureAi';
import { sanitizeCitations } from './citations';
import type { LlmConfig } from './providers';
import { composeStageInstruction, type PromptSettings } from './prompts';
import type { DeepNote, Paper, PaperSummary } from '../types';
import type { Screening } from './pipelineModel';
import { reviewFromJson, verifyReview } from './review';

export interface PipelineAiOptions {
  prompts?: PromptSettings;
  steering?: string;
}

export function paperEvidence(paper: Paper, n: number, abstractLength = 1800) {
  return {
    n,
    题名: paper.title.slice(0, 400),
    年份: paper.year,
    来源: paper.venue.slice(0, 200),
    摘要: paper.abstract.slice(0, abstractLength),
  };
}

export async function rankBatch(
  config: LlmConfig,
  topic: string,
  papers: Paper[],
  signal: AbortSignal,
  options?: PipelineAiOptions,
): Promise<Screening[]> {
  const instruction = composeStageInstruction({
    coreContract:
      '根据题名、摘要为课题筛选文献，逐条评分。0=无关，50=背景相关，65=直接相关，90=核心证据。没有摘要只能按题名判断。返回 {"papers":[{"n":1,"score":70,"reason":"中文一句话"}]}。每个输入编号恰好出现一次。',
    stage: 'screening',
    prompts: options?.prompts,
    steering: options?.steering,
  });
  const parsed = await askJson(
    config,
    instruction,
    { topic: topic.slice(0, 1000), papers: papers.map((paper, i) => paperEvidence(paper, i + 1, 850)) },
    3500,
    signal,
  );
  const rows = Array.isArray(parsed.papers) ? parsed.papers.map(objectOf) : [];
  const rankings = new Map<number, Screening>();
  for (const row of rows) {
    const n = jsonNumber(row.n);
    const paper = Number.isInteger(n) ? papers[n - 1] : undefined;
    const score = jsonNumber(row.score);
    const reason = clip(row.reason, 250);
    if (!paper || !reason || !Number.isFinite(score) || score < 0 || score > 100) continue;
    rankings.set(n, { paperId: paper.id, score: Math.round(score), reason, selected: false });
  }
  if (rankings.size !== papers.length || rows.length !== papers.length) {
    throw new LlmOutputError('模型未为本批每篇文献返回唯一编号、有效评分和理由。请继续重试此批。');
  }
  return [...rankings.values()];
}

export async function summarizeBatch(
  config: LlmConfig,
  topic: string,
  papers: Paper[],
  signal: AbortSignal,
  options?: PipelineAiOptions,
) {
  signal.throwIfAborted();
  const summaries = new Map<string, PaperSummary>();
  const withAbstract = papers.filter((paper) => paper.abstract.trim());
  for (const paper of papers) {
    if (!paper.abstract.trim()) {
      summaries.set(paper.id, {
        question: paper.title.slice(0, 600),
        method: '摘要未说明',
        findings: '摘要未提供研究发现',
        limitations: '摘要未说明局限性',
        relevance: '仅可按题名筛选，请阅读原文。',
        noAbstract: true,
        caveat: NO_ABSTRACT_CAVEAT,
      });
    }
  }
  if (!withAbstract.length) return Object.fromEntries(summaries);
  const instruction = composeStageInstruction({
    coreContract:
      '只依据给定摘要，逐篇用简体中文提炼。每篇摘要未提及的方法、数据和结论必须标明缺失，不得补写。每个编号恰好一次。返回 {"papers":[{"n":1,"question":"研究问题","method":"方法","findings":"发现","limitations":"局限性（摘要未提及则写摘要未说明）","relevance":"与课题的关系"}]}。',
    stage: 'summary',
    prompts: options?.prompts,
    steering: options?.steering,
  });
  const parsed = await askJson(
    config,
    instruction,
    { topic: topic.slice(0, 1000), papers: withAbstract.map((paper, i) => paperEvidence(paper, i + 1, 3500)) },
    5500,
    signal,
  );
  const rows = Array.isArray(parsed.papers) ? parsed.papers.map(objectOf) : [];
  for (const row of rows) {
    const n = jsonNumber(row.n);
    const paper = Number.isInteger(n) ? withAbstract[n - 1] : undefined;
    if (!paper) continue;
    const summary: PaperSummary = {
      question: clip(row.question, 600),
      method: clip(row.method, 900),
      findings: clip(row.findings, 1200),
      limitations: clip(row.limitations, 700) || '摘要未说明局限性',
      relevance: clip(row.relevance, 750),
      noAbstract: false,
      caveat: null,
    };
    if (summary.question && summary.method && summary.findings && summary.relevance) {
      summaries.set(paper.id, summary);
    }
  }
  if (summaries.size !== papers.length || rows.length !== withAbstract.length) {
    throw new LlmOutputError('模型未为本批每篇文献返回唯一编号和完整总结。请继续重试此批。');
  }
  return Object.fromEntries(summaries);
}

export async function summarizeOnePaper(
  config: LlmConfig,
  topic: string,
  paper: Paper,
  signal: AbortSignal,
  options?: PipelineAiOptions,
): Promise<PaperSummary> {
  const result = await summarizeBatch(config, topic, [paper], signal, options);
  const entry = result[paper.id];
  if (!entry) throw new LlmOutputError('模型未能生成该篇文献的结构化总结，请重试。');
  return entry;
}

export async function draftReview(
  config: LlmConfig,
  topic: string,
  papers: Paper[],
  summaries: ProjectSummaries,
  signal: AbortSignal,
  options?: PipelineAiOptions,
) {
  const instruction = composeStageInstruction({
    coreContract:
      '写简体中文学术文献综述。结合课题组织背景、研究进展（按方法或问题分节）、不同研究的共识与分歧、研究不足和课题切入点。写连贯段落，避免逐篇罗列。事实性陈述按给定 n 引用，格式为独立的 [1][2]。不要编写参考文献表，不要列出给定记录之外的作者、论文或 DOI。无摘要时只可说明研究主题。输出 {"title":"综述标题","sections":[{"heading":"小节标题","paragraphs":["正文 [1]"]}]}。',
    stage: 'review',
    prompts: options?.prompts,
    steering: options?.steering,
    includeUserPrompt: true,
  });
  const parsed = await askJson(
    config,
    instruction,
    {
      topic: topic.slice(0, 1000),
      papers: papers.map((paper, i) => {
        const summary = paper.abstract.trim() ? summaries[paper.id] : undefined;
        return {
          ...paperEvidence(paper, i + 1, 1150),
          summary: summary && {
            question: clip(summary.question, 250),
            method: clip(summary.method, 350),
            findings: clip(summary.findings, 550),
            limitations: summary.limitations ? clip(summary.limitations, 250) : undefined,
            relevance: clip(summary.relevance, 250),
          },
        };
      }),
    },
    11_000,
    signal,
  );
  try {
    return reviewFromJson(parsed, papers);
  } catch (error) {
    throw new LlmOutputError('模型未生成含有效引文的综述小节。请重试，或调整纳入文献。', { cause: error });
  }
}

export async function regenerateReviewSection(options: {
  config: LlmConfig;
  topic: string;
  heading: string;
  currentBody: string;
  otherHeadings: string[];
  papers: Paper[];
  summaries: ProjectSummaries;
  sectionInstruction?: string;
  prompts?: PromptSettings;
  steering?: string;
  signal: AbortSignal;
}): Promise<{ heading: string; body: string }> {
  const combinedSteering = [options.steering?.trim(), options.sectionInstruction?.trim()].filter(Boolean).join('；');
  const instruction = composeStageInstruction({
    coreContract:
      '仅重写/改写综述中的指定单节，不得改动其他小节。所有事实性陈述必须严格依据给定文献并按编号 [1][2] 引用；禁止编造文献、作者、DOI 或摘要未出现的数据。不要输出参考文献表。返回 {"heading":"小节标题","paragraphs":["连贯学术段落 [1]"]}。',
    stage: 'review',
    prompts: options.prompts,
    steering: combinedSteering,
    includeUserPrompt: true,
  });
  const parsed = await askJson(
    options.config,
    instruction,
    {
      topic: options.topic.slice(0, 1000),
      targetSection: { heading: options.heading.slice(0, 120), currentBody: options.currentBody.slice(0, 5000) },
      otherHeadings: options.otherHeadings.slice(0, 12),
      papers: options.papers.map((paper, i) => {
        const summary = paper.abstract.trim() ? options.summaries[paper.id] : undefined;
        return {
          ...paperEvidence(paper, i + 1, 1150),
          summary: summary && {
            question: clip(summary.question, 220),
            method: clip(summary.method, 320),
            findings: clip(summary.findings, 480),
            limitations: summary.limitations ? clip(summary.limitations, 220) : undefined,
            relevance: clip(summary.relevance, 220),
          },
        };
      }),
    },
    4500,
    options.signal,
  );
  const nextHeading = clip(parsed.heading, 120).replace(/\s+/g, ' ') || options.heading;
  const paragraphs = stringList(parsed.paragraphs, 10, 3500);
  if (!paragraphs.length) {
    throw new LlmOutputError('模型未能返回有效的小节段落，请重试。');
  }
  const checked = verifyReview(`## ${nextHeading}\n\n${paragraphs.join('\n\n')}`, options.papers);
  const body = checked.text.replace(/^##\s+[^\n]+\n*/, '').trim();
  if (!body) throw new LlmOutputError('改写后的小节内容为空，请重试。');
  return { heading: nextHeading, body };
}

/**
 * Evidence-gated deeper reading for a single paper ("加深这一篇").
 * Uses ONLY the paper's verified metadata, abstract, and optional already-legal OA text.
 * Never invents papers, data, or conclusions not present in the provided text.
 */
export async function deepenPaper(options: {
  config: LlmConfig;
  topic: string;
  paper: Paper;
  oaText?: string;
  prompts?: PromptSettings;
  steering?: string;
  signal: AbortSignal;
}): Promise<DeepNote> {
  const { paper } = options;
  const abstractText = paper.abstract.trim();
  const legalOaText = (options.oaText ?? '').trim().slice(0, 12_000);
  const now = new Date().toISOString();

  if (!abstractText && !legalOaText) {
    return {
      question: paper.title.slice(0, 600),
      method: '当前记录既无摘要也未提供合法开放获取原文，无法判断研究方法。',
      findings: '当前记录既无摘要也未提供合法开放获取原文，禁止由题名推断研究发现。',
      limitations: '缺少摘要与合法 OA 原文，暂无法评估方法学与样本局限。',
      relevance: '仅可依据题名判断是否与课题方向相关，建议通过 DOI 或合法 OA 链接阅读原文后补充。',
      evidenceSource: 'title-only',
      caveat: '证据门控：原文未提供摘要或合法 OA 正文，已禁止模型补写具体实验数据或结论。',
      updatedAt: now,
    };
  }

  const evidenceSource: DeepNote['evidenceSource'] = legalOaText ? 'abstract+oa' : 'abstract';
  const instruction = composeStageInstruction({
    coreContract:
      '对单篇文献做证据受限的深度精读笔记（简体中文）。严格只依据提供的摘要与（如有）合法开放获取原文片段，禁止补充原文未出现的数值、实验条件、样本量或引用其他论文。若某项未提及必须明确写出“所提供摘要/OA 原文未披露”。返回 JSON：{"question":"核心研究问题与背景","method":"研究方法与实验/分析设计","findings":"主要发现与关键证据","limitations":"研究局限、边界条件与证据缺口","relevance":"对本课题的具体启发与可借鉴切入点"}。',
    stage: 'deepen',
    prompts: options.prompts,
    steering: options.steering,
  });

  const parsed = await askJson(
    options.config,
    instruction,
    {
      topic: options.topic.slice(0, 1000),
      paper: {
        题名: paper.title.slice(0, 400),
        年份: paper.year,
        来源: paper.venue.slice(0, 200),
        DOI: paper.doi,
        摘要: abstractText.slice(0, 4500),
        ...(legalOaText ? { 合法开放获取原文片段: legalOaText } : {}),
      },
    },
    3200,
    options.signal,
  );

  return {
    question: clip(parsed.question, 900) || '模型未给出研究问题。',
    method: clip(parsed.method, 1200) || '所提供摘要未披露具体方法。',
    findings: clip(parsed.findings, 1500) || '所提供摘要未披露主要发现。',
    limitations: clip(parsed.limitations, 1000) || '所提供摘要未披露明确局限性。',
    relevance: clip(parsed.relevance, 1000) || '模型未说明与课题的具体关联。',
    evidenceSource,
    caveat:
      evidenceSource === 'abstract'
        ? '基于题录与摘要生成（未包含付费墙全文）；写进论文前请对照原文核验细节。'
        : '基于摘要与已加载的合法开放获取（OA）原文片段生成。',
    updatedAt: now,
  };
}

/**
 * Evidence-gated deeper synthesis for a single review section ("加深这一节").
 * Grounded strictly in the selected verified papers and their abstracts/summaries; no invented papers.
 */
export async function deepenSection(options: {
  config: LlmConfig;
  topic: string;
  heading: string;
  sectionBody: string;
  papers: Paper[];
  summaries: ProjectSummaries;
  prompts?: PromptSettings;
  steering?: string;
  signal: AbortSignal;
}): Promise<DeepNote> {
  const { papers } = options;
  if (!papers.length) throw new Error('请先纳入至少一篇真实文献后再加深本节。');

  const instruction = composeStageInstruction({
    coreContract:
      '对文献综述中的指定小节做证据受限的深度结构化笔记（简体中文）。严格只能引用给定编号 [1][2] 对应的真实文献与摘要，严禁编造文献、作者、DOI 或未提及数据。返回 JSON：{"question":"本节聚焦的核心问题","method":"纳入文献采用的主要方法与路线对比","findings":"核心共识、分歧与关键实证发现（附 [n] 引用）","limitations":"现有文献共同局限与证据缺口（附 [n] 引用）","relevance":"对本课题设计与论述的具体切入价值"}。',
    stage: 'deepen',
    prompts: options.prompts,
    steering: options.steering,
    includeUserPrompt: true,
  });

  const parsed = await askJson(
    options.config,
    instruction,
    {
      topic: options.topic.slice(0, 1000),
      section: { heading: options.heading.slice(0, 150), body: options.sectionBody.slice(0, 4500) },
      papers: papers.map((paper, i) => {
        const summary = paper.abstract.trim() ? options.summaries[paper.id] : undefined;
        return {
          ...paperEvidence(paper, i + 1, 1400),
          summary: summary && {
            question: clip(summary.question, 220),
            method: clip(summary.method, 300),
            findings: clip(summary.findings, 450),
            limitations: summary.limitations ? clip(summary.limitations, 220) : undefined,
            relevance: clip(summary.relevance, 220),
          },
        };
      }),
    },
    3800,
    options.signal,
  );

  const allowedDois = papers.flatMap((paper) => (paper.doi ? [paper.doi] : []));
  const cleanField = (raw: unknown, max: number, fallback: string) => {
    const text = clip(raw, max);
    if (!text) return fallback;
    return sanitizeCitations(text, papers.length, allowedDois).text;
  };

  const question = cleanField(parsed.question, 900, '模型未给出本节核心问题。');
  const method = cleanField(parsed.method, 1200, '所纳入摘要未提供足够方法对比。');
  const findings = cleanField(parsed.findings, 1500, '所纳入摘要未提供足够实证发现。');
  const limitations = cleanField(parsed.limitations, 1000, '所纳入摘要未明确说明局限性。');
  const relevance = cleanField(parsed.relevance, 1000, '模型未说明对本课题的具体价值。');
  const combined = `${question}\n${method}\n${findings}\n${limitations}\n${relevance}`;
  const citedNumbers = [...new Set([...combined.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= papers.length))].sort((a, b) => a - b);

  return {
    question,
    method,
    findings,
    limitations,
    relevance,
    evidenceSource: 'abstract',
    caveat: '严格基于当前已纳入文献的真实摘要提炼，已过滤越界引用编号；禁止编造新文献。',
    citedNumbers,
    updatedAt: new Date().toISOString(),
  };
}

type ProjectSummaries = Record<string, PaperSummary>;
