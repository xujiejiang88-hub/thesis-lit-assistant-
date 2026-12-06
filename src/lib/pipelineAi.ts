import { askJson, LlmOutputError } from './llm';
import { clip, jsonNumber, objectOf } from './llmJson';
import { NO_ABSTRACT_CAVEAT } from './literatureAi';
import type { LlmConfig } from './providers';
import type { Paper, PaperSummary } from '../types';
import type { Screening } from './pipelineModel';
import { reviewFromJson } from './review';

export function paperEvidence(paper: Paper, n: number, abstractLength = 1800) {
  return { n, 题名: paper.title.slice(0, 400), 年份: paper.year, 来源: paper.venue.slice(0, 200),
    摘要: paper.abstract.slice(0, abstractLength) };
}

export async function rankBatch(config: LlmConfig, topic: string, papers: Paper[], signal: AbortSignal): Promise<Screening[]> {
  const parsed = await askJson(config,
    '根据题名、摘要为课题筛选文献，逐条评分。0=无关，50=背景相关，65=直接相关，90=核心证据。没有摘要只能按题名判断。返回 {"papers":[{"n":1,"score":70,"reason":"中文一句话"}]}。每个输入编号恰好出现一次。',
    { topic: topic.slice(0, 1000), papers: papers.map((paper, i) => paperEvidence(paper, i + 1, 850)) }, 3500, signal);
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

export async function summarizeBatch(config: LlmConfig, topic: string, papers: Paper[], signal: AbortSignal) {
  signal.throwIfAborted();
  const summaries = new Map<string, PaperSummary>();
  const withAbstract = papers.filter((paper) => paper.abstract.trim());
  for (const paper of papers) {
    if (!paper.abstract.trim()) summaries.set(paper.id, {
      question: paper.title.slice(0, 600), method: '摘要未说明', findings: '摘要未提供研究发现',
      relevance: '仅可按题名筛选，请阅读原文。', noAbstract: true, caveat: NO_ABSTRACT_CAVEAT,
    });
  }
  if (!withAbstract.length) return Object.fromEntries(summaries);
  const parsed = await askJson(config,
    '只依据给定摘要，逐篇用简体中文提炼。每篇摘要未提及的方法、数据和结论必须标明缺失，不得补写。每个编号恰好一次。返回 {"papers":[{"n":1,"question":"研究问题","method":"方法","findings":"发现","relevance":"与课题的关系"}]}。',
    { topic: topic.slice(0, 1000), papers: withAbstract.map((paper, i) => paperEvidence(paper, i + 1, 3500)) }, 5500, signal);
  const rows = Array.isArray(parsed.papers) ? parsed.papers.map(objectOf) : [];
  for (const row of rows) {
    const n = jsonNumber(row.n);
    const paper = Number.isInteger(n) ? withAbstract[n - 1] : undefined;
    if (!paper) continue;
    const summary = {
      question: clip(row.question, 600), method: clip(row.method, 900), findings: clip(row.findings, 1200),
      relevance: clip(row.relevance, 750), noAbstract: false, caveat: null,
    };
    if (summary.question && summary.method && summary.findings && summary.relevance) summaries.set(paper.id, summary);
  }
  if (summaries.size !== papers.length || rows.length !== withAbstract.length) {
    throw new LlmOutputError('模型未为本批每篇文献返回唯一编号和完整总结。请继续重试此批。');
  }
  return Object.fromEntries(summaries);
}

export async function draftReview(
  config: LlmConfig, topic: string, papers: Paper[], summaries: ProjectSummaries, signal: AbortSignal,
) {
  const parsed = await askJson(config,
    '写简体中文学术文献综述。结合课题组织背景、研究进展（按方法或问题分节）、不同研究的共识与分歧、研究不足和课题切入点。写连贯段落，避免逐篇罗列。事实性陈述按给定 n 引用，格式为独立的 [1][2]。不要编写参考文献表，不要列出给定记录之外的作者、论文或 DOI。无摘要时只可说明研究主题。输出 {"title":"综述标题","sections":[{"heading":"小节标题","paragraphs":["正文 [1]"]}]}。',
    { topic: topic.slice(0, 1000), papers: papers.map((paper, i) => {
      const summary = paper.abstract.trim() ? summaries[paper.id] : undefined;
      return {
        ...paperEvidence(paper, i + 1, 1150),
        summary: summary && {
          question: clip(summary.question, 250), method: clip(summary.method, 350),
          findings: clip(summary.findings, 550), relevance: clip(summary.relevance, 250),
        },
      };
    }) }, 11_000, signal);
  try {
    return reviewFromJson(parsed, papers);
  } catch (error) {
    throw new LlmOutputError('模型未生成含有效引文的综述小节。请重试，或调整纳入文献。', { cause: error });
  }
}

type ProjectSummaries = Record<string, PaperSummary>;
