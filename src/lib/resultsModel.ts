import type { Paper } from '../types';
import { clip, jsonNumber, objectOf, stringList } from './llmJson';
import { verifyReview } from './review';

export const UNSUPPORTED = '无文献支撑/unsupported';

export type ClaimGateStatus = 'supported' | 'contrasted' | 'unsupported';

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

export interface EvidenceGateSummary {
  total: number;
  supported: number;
  contrastedOnly: number;
  unsupported: number;
}

function evidenceQuote(value: unknown, corpus: string): string {
  if (typeof value !== 'string') return '';
  const quote = value.replace(/\s+/g, ' ').trim();
  if (quote.length < 12 || quote.length > 400) return '';
  const haystack = corpus.replace(/\s+/g, ' ');
  const index = haystack.toLowerCase().indexOf(quote.toLowerCase());
  if (index < 0) return '';
  return haystack.slice(index, index + quote.length);
}

function quotableCorpus(paper: Paper, extras?: Readonly<Record<string, string>>): string {
  return [paper.abstract, extras?.[paper.id] ?? ''].filter((part) => part.trim()).join('\n').slice(0, 20_000);
}

/**
 * PaperQA-style hard gate for model-proposed matches:
 * every match must map to a real paper in `papers`, carry a valid relation,
 * and include a verbatim substring quote verified against that paper's abstract.
 */
export function checkMatches(
  value: unknown,
  claims: number,
  papers: readonly Paper[],
  extras?: Readonly<Record<string, string>>,
): Map<number, EvidenceMatch[]> {
  const result = new Map<number, EvidenceMatch[]>();
  for (const row of Array.isArray(value) ? value.map(objectOf) : []) {
    const n = jsonNumber(row.claim);
    const paperIndex = jsonNumber(row.paper);
    const paper = Number.isInteger(paperIndex) ? papers[paperIndex - 1] : undefined;
    const corpus = paper ? quotableCorpus(paper, extras) : '';
    if (!Number.isInteger(n) || n < 1 || n > claims || !paper || !corpus.trim()) continue;
    const relation = row.relation;
    if (relation !== 'supports' && relation !== 'contrasts') continue;
    const quote = evidenceQuote(row.quote, corpus);
    const reason = clip(row.reason, 300);
    if (!quote || !reason) continue;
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

export function claimCitation(
  claim: ResultClaim,
  references: readonly Paper[],
  extras?: Readonly<Record<string, string>>,
) {
  const allowed = new Map(references.map((paper, index) => [paper.id, { number: index + 1, corpus: quotableCorpus(paper, extras) }]));
  const seen = new Set<string>();
  const matches = claim.matches.flatMap((match) => {
    const record = allowed.get(match.paperId);
    if (!record || seen.has(match.paperId) || !['supports', 'contrasts'].includes(match.relation)) return [];
    const quote = evidenceQuote(match.quote, record.corpus);
    if (!quote) return [];
    seen.add(match.paperId);
    return [{ ...match, quote, number: record.number }];
  });
  const cite = (relation: EvidenceMatch['relation']) => matches.filter((match) => match.relation === relation)
    .map((match) => `[${match.number}]`).join('');
  const support = cite('supports');
  const contrast = cite('contrasts');
  const supported = Boolean(support);
  const gateStatus: ClaimGateStatus = supported ? 'supported' : contrast ? 'contrasted' : 'unsupported';
  return {
    matches,
    supported,
    gateStatus,
    unsupportedTag: supported ? null : '无文献支撑',
    placement: [support ? `支持 ${support}` : UNSUPPORTED, contrast ? `对照 ${contrast}` : ''].filter(Boolean).join('；'),
  };
}

export function summarizeEvidenceGate(
  claims: readonly ResultClaim[],
  references: readonly Paper[],
  extras?: Readonly<Record<string, string>>,
): EvidenceGateSummary {
  let supported = 0;
  let contrastedOnly = 0;
  let unsupported = 0;
  for (const claim of claims) {
    const { gateStatus } = claimCitation(claim, references, extras);
    if (gateStatus === 'supported') supported += 1;
    else if (gateStatus === 'contrasted') contrastedOnly += 1;
    else unsupported += 1;
  }
  return { total: claims.length, supported, contrastedOnly, unsupported };
}

export function resultsMarkdown(
  results: ResultsDraft,
  references: readonly Paper[],
  extras?: Readonly<Record<string, string>>,
): string {
  const heading = (value: string) => cleanResultsText(value).replace(/\s+/g, ' ');
  const bullets = (values: string[]) => values.map((value) => `- ${cleanResultsText(value)}`);
  return [
    '# 研究结果与讨论', '## 关键发现', ...bullets(results.findings),
    ...(results.tables.length ? ['## 数据表摘要', ...bullets(results.tables)] : []),
    '## 结果', ...results.results.map(cleanResultsText), '## 讨论',
    ...results.claims.flatMap((claim) => [
      `### ${heading(claim.statement)}`, cleanResultsText(claim.paragraph), claimCitation(claim, references, extras).placement,
    ]),
  ].join('\n\n');
}
