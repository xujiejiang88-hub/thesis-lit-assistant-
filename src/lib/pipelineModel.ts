import type { KeywordSuggestion, Paper, PaperSummary } from '../types';
import type { CitationCheck } from './citations';
import type { ResultsDraft, ResultMaterial } from './resultsModel';

export const STAGES = ['检索词', '多库检索', '相关性筛选', '结构化总结', '综述与引文核验', '开放获取', '导出准备'] as const;
export const SELECT_LIMIT = 20;

export interface Screening {
  paperId: string;
  score: number;
  reason: string;
  selected: boolean;
}

export interface Project {
  id: string;
  updatedAt: string;
  revision: number;
  topic: string;
  mode: 'auto' | 'step';
  includeImports: boolean;
  useS2: boolean;
  imports: Paper[];
  stage: number;
  status: 'ready' | 'running' | 'failed' | 'cancelled' | 'done';
  progress: string;
  error: string;
  queries: string[];
  keywords: KeywordSuggestion | null;
  papers: Paper[];
  excluded: string[];
  searchedQueries: string[];
  searchWarnings: string[];
  screening: Screening[];
  summaries: Record<string, PaperSummary>;
  review: CitationCheck | null;
  oa: Record<string, { message: string; failed?: boolean }>;
  materials: ResultMaterial[];
  results: ResultsDraft | null;
  resultPapers: Paper[];
}

export function newProject(topic: string, mode: Project['mode'], options: Pick<Project, 'includeImports' | 'useS2' | 'imports'>): Project {
  return {
    id: crypto.randomUUID(), revision: 0, updatedAt: new Date().toISOString(), topic: topic.trim(), mode, ...options,
    stage: 0, status: 'ready', progress: '', error: '', queries: [], keywords: null,
    papers: [], excluded: [], searchedQueries: [], searchWarnings: [],
    screening: [], summaries: {}, review: null, oa: {},
    materials: [], results: null, resultPapers: [],
  };
}

export function screenedPapers(project: Project): Paper[] {
  const papers = new Map(project.papers.map((paper) => [paper.id, paper]));
  const unavailable = new Set(project.excluded);
  return project.screening.filter((entry) => entry.selected).flatMap((entry) => {
    const paper = papers.get(entry.paperId);
    if (!paper || unavailable.has(paper.id)) return [];
    unavailable.add(paper.id);
    return [paper];
  });
}

export function projectReferences(project: Project): Paper[] {
  const matched = new Map(project.resultPapers.map((paper) => [paper.id, paper]));
  const selected = screenedPapers(project).map((paper) => {
    const evidence = matched.get(paper.id);
    matched.delete(paper.id);
    return !paper.abstract.trim() && evidence?.abstract ? { ...paper, abstract: evidence.abstract } : paper;
  });
  return [...selected, ...matched.values()];
}

export function invalidateStages(project: Project, from: number): Project {
  return {
    ...project,
    stage: Math.min(from, project.stage),
    status: 'ready',
    progress: '',
    error: '',
    ...(from <= 1 ? { papers: [], excluded: [], searchedQueries: [], searchWarnings: [] } : {}),
    ...(from <= 2 ? { screening: [] } : {}),
    ...(from <= 3 ? { summaries: {} } : {}),
    ...(from <= 4 ? { review: null } : {}),
    ...(from <= 5 ? { oa: {} } : {}),
  };
}
