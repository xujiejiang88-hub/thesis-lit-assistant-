import { askJson } from './llm';
import { clip, objectOf } from './llmJson';
import { NO_ABSTRACT_CAVEAT } from './literatureAi';
import type { LlmConfig } from './providers';
import type { Paper, PaperSummary } from '../types';
import type { Screening } from './pipelineModel';
import { reviewFromJson } from './review';

export function paperEvidence(paper: Paper, n: number, abstractLength = 1800) {
  return { n, 题名: paper.title, 年份: paper.year, 来源: paper.venue, 摘要: paper.abstract.slice(0, abstractLength) };
}

export async function rankBatch(config: LlmConfig, topic: string, papers: Paper[], signal: AbortSignal): Promise<Screening[]> {
  const parsed = await askJson(config,
    '根据题名、摘要为课题筛选文献，逐条评分。0=无关，50=背景相关，65=直接相关，90=核心证据。没有摘要只能按题名判断。返回 {"papers":[{"n":1,"score":70,"reason":"中文一句话"}]}。每个输入编号恰好出现一次。',
    { topic, papers: papers.map((paper, i) => paperEvidence(paper, i + 1, 850)) }, 3500, signal);
  const rows = Array.isArray(parsed.papers) ? parsed.papers.map(objectOf) : [];
  const rankings = new Map<number, Screening>();
  for (const row of rows) {
    const n = Number(row.n);
    const paper = Number.isInteger(n) ? papers[n - 1] : undefined;
    const score = Number(row.score);
    const reason = clip(row.reason, 250);
    if (!paper || !reason || row.score == null || !Number.isFinite(score) || score < 0 || score > 100) continue;
    rankings.set(n, { paperId: paper.id, score: Math.round(score), reason, selected: false });
  }
  if (rankings.size !== papers.length) throw new Error('相关性筛选缺少文献评分或理由。可继续重试此批。');
  return [...rankings.values()];
}

export async function summarizeBatch(config: LlmConfig, topic: string, papers: Paper[], signal: AbortSignal) {
  const summaries = new Map<string, PaperSummary>();
  const withAbstract = papers.filter((paper) => paper.abstract.trim());
  for (const paper of papers) {
    if (!paper.abstract.trim()) summaries.set(paper.id, {
      question: paper.title, method: '摘要未说明', findings: '摘要未提供研究发现',
      relevance: '仅可按题名筛选，请阅读原文。', noAbstract: true, caveat: NO_ABSTRACT_CAVEAT,
    });
  }
  if (!withAbstract.length) return Object.fromEntries(summaries);
  const parsed = await askJson(config,
    '只依据给定摘要，逐篇用简体中文提炼。每篇摘要未提及的方法、数据和结论必须标明缺失，不得补写。每个编号恰好一次。返回 {"papers":[{"n":1,"question":"研究问题","method":"方法","findings":"发现","relevance":"与课题的关系"}]}。',
    { topic, papers: withAbstract.map((paper, i) => paperEvidence(paper, i + 1, 3500)) }, 5500, signal);
  for (const row of Array.isArray(parsed.papers) ? parsed.papers.map(objectOf) : []) {
    const n = Number(row.n);
    const paper = Number.isInteger(n) ? withAbstract[n - 1] : undefined;
    if (!paper) continue;
    const summary = {
      question: clip(row.question, 600), method: clip(row.method, 900), findings: clip(row.findings, 1200),
      relevance: clip(row.relevance, 750), noAbstract: false, caveat: null,
    };
    if (summary.question && summary.method && summary.findings && summary.relevance) summaries.set(paper.id, summary);
  }
  if (summaries.size !== papers.length) throw new Error('模型未返回完整的逐篇总结。可继续重试此批。');
  return Object.fromEntries(summaries);
}

export async function draftReview(
  config: LlmConfig, topic: string, papers: Paper[], summaries: ProjectSummaries, signal: AbortSignal,
) {
  const parsed = await askJson(config,
    '写简体中文学术文献综述。结合课题组织背景、研究进展（按方法或问题分节）、不同研究的共识与分歧、研究不足和课题切入点。写连贯段落，避免逐篇罗列。事实性陈述按给定 n 引用，格式为独立的 [1][2]。不要编写参考文献表，不要列出给定记录之外的作者、论文或 DOI。无摘要时只可说明研究主题。输出 {"title":"综述标题","sections":[{"heading":"小节标题","paragraphs":["正文 [1]"]}]}。',
    { topic, papers: papers.map((paper, i) => ({
      ...paperEvidence(paper, i + 1, 1150), summary: summaries[paper.id],
    })) }, 11_000, signal);
  return reviewFromJson(parsed, papers);
}

type ProjectSummaries = Record<string, PaperSummary>;
