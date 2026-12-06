import type { Paper } from '../types';
import { clip, objectOf, stringList } from './llmJson';
import { verifyReview } from './review';

export const UNSUPPORTED = '无文献支撑/unsupported';

export interface ResultMaterial {
  id: string;
  name: string;
  text: string;
  image?: string;
  warning?: string;
}

export interface EvidenceMatch {
  paperId: string;
  relation: 'supports' | 'contrasts';
  quote: string;
  reason: string;
}

export interface ResultClaim {
  statement: string;
  paragraph: string;
  query: string;
  matches: EvidenceMatch[];
}

export interface ResultsDraft {
  findings: string[];
  tables: string[];
  results: string[];
  claims: ResultClaim[];
  warnings: string[];
}

function evidenceText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase().trim();
}

export function checkMatches(value: unknown, claims: number, papers: readonly Paper[]): Map<number, EvidenceMatch[]> {
  const result = new Map<number, EvidenceMatch[]>();
  for (const row of Array.isArray(value) ? value.map(objectOf) : []) {
    const n = Number(row.claim);
    const paperIndex = Number(row.paper);
    const paper = Number.isInteger(paperIndex) ? papers[paperIndex - 1] : undefined;
    if (!Number.isInteger(n) || n < 1 || n > claims || !paper) continue;
    const relation = row.relation;
    if (relation !== 'supports' && relation !== 'contrasts') continue;
    const quote = clip(row.quote, 400);
    const reason = clip(row.reason, 300);
    const normalized = evidenceText(quote);
    if (normalized.length < 12 || !reason || !evidenceText(paper.abstract.slice(0, 1800)).includes(normalized)) continue;
    const matches = result.get(n) ?? [];
    if (!matches.some((item) => item.paperId === paper.id)) matches.push({ paperId: paper.id, relation, quote, reason });
    result.set(n, matches);
  }
  return result;
}

export function parseResults(raw: Record<string, unknown>): ResultsDraft {
  const strings = (value: unknown) => stringList(value, 12, 1800).map((text) => cleanResultsText(text)).filter(Boolean);
  const claims = (Array.isArray(raw.claims) ? raw.claims : []).map(objectOf).slice(0, 8).flatMap((row) => {
    const statement = cleanResultsText(clip(row.statement, 500));
    const paragraph = cleanResultsText(clip(row.paragraph, 2000));
    const query = cleanResultsText(clip(row.query, 180));
    return statement && paragraph ? [{ statement, paragraph, query, matches: [] }] : [];
  });
  const result = { findings: strings(raw.findings), tables: strings(raw.tables), results: strings(raw.results), claims, warnings: [] };
  if (!result.findings.length || !result.results.length || !result.claims.length) {
    throw new Error('模型未返回完整的结果与讨论结构。请检查材料内容或重试。');
  }
  return result;
}

export function cleanResultsText(text: string): string {
  return verifyReview(text, []).text;
}

export function claimCitation(claim: ResultClaim, references: readonly Paper[]) {
  const allowed = new Map(references.map((paper, index) => [paper.id, index + 1]));
  const matches = claim.matches.flatMap((match) => {
    const number = allowed.get(match.paperId);
    return number ? [{ ...match, number }] : [];
  });
  const cite = (relation: EvidenceMatch['relation']) => matches.filter((match) => match.relation === relation)
    .map((match) => `[${match.number}]`).join('');
  const support = cite('supports');
  const contrast = cite('contrasts');
  return {
    matches,
    placement: [support ? `支持 ${support}` : UNSUPPORTED, contrast ? `对照 ${contrast}` : ''].filter(Boolean).join('；'),
  };
}

export function resultsMarkdown(results: ResultsDraft, references: readonly Paper[]): string {
  const heading = (value: string) => cleanResultsText(value).replace(/\s+/g, ' ');
  const bullets = (values: string[]) => values.map((value) => `- ${cleanResultsText(value)}`);
  return [
    '# 研究结果与讨论', '## 关键发现', ...bullets(results.findings),
    ...(results.tables.length ? ['## 数据表摘要', ...bullets(results.tables)] : []),
    '## 结果', ...results.results.map(cleanResultsText), '## 讨论',
    ...results.claims.flatMap((claim) => [
      `### ${heading(claim.statement)}`, cleanResultsText(claim.paragraph), claimCitation(claim, references).placement,
    ]),
  ].join('\n\n');
}
