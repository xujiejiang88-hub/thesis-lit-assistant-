import type { DeepNote, DeepRead, KeywordSuggestion, Paper, PaperSummary, StoredFullText, UploadedFigure } from '../types';
import type { CitationCheck } from './citations';
import type { ResultsDraft, ResultMaterial } from './resultsModel';
import { createDefaultWorkflow, type ThesisWorkflowState } from './workflowModel';

export const STAGES = ['检索词', '多库检索', '相关性筛选', '结构化总结', '综述与引文核验', '开放获取', '导出准备'] as const;
export const SELECT_LIMIT = 20;

/**
 * Keeps manually overridden rows, then fills the remaining inclusion slots
 * from automatic rows (highest score first). A row that is already marked
 * selected still consumes a slot, so a second search cannot push the
 * included set past SELECT_LIMIT.
 */
export function capAutoScreening(
  overridden: readonly Screening[],
  autoRows: readonly Screening[],
  limit = SELECT_LIMIT,
): Screening[] {
  let remaining = Math.max(0, limit - overridden.filter((row) => row.selected).length);
  const capped = [...autoRows]
    .sort((left, right) => right.score - left.score)
    .map((row) => {
      const selected = remaining > 0 && (row.selected || row.score >= 65);
      if (selected) remaining -= 1;
      return { ...row, selected };
    });
  return [...overridden, ...capped];
}

export interface Screening {
  paperId: string;
  score: number;
  reason: string;
  selected: boolean;
  /** True when the user manually toggled selection, edited reason, reordered, or added this row. */
  userOverride?: boolean;
}

export interface ProjectOverrides {
  keywords?: boolean;
  queries?: boolean;
  papers?: boolean;
  screening?: boolean;
  summaries?: Record<string, boolean>;
  review?: boolean;
  reviewSections?: Record<string, boolean>;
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
  activeAction?: string;
  error: string;
  steering?: string;
  overrides?: ProjectOverrides;
  queries: string[];
  keywords: KeywordSuggestion | null;
  papers: Paper[];
  excluded: string[];
  searchedQueries: string[];
  searchWarnings: string[];
  screening: Screening[];
  summaries: Record<string, PaperSummary>;
  deepNotes?: Record<string, DeepNote>;
  sectionNotes?: Record<string, DeepNote>;
  /** Per-paper deep read of legal full text or an abstract-only fallback. */
  deepReads?: Record<string, DeepRead>;
  /** Extracted text from a legal OA PDF or a PDF the user uploaded. */
  fullTexts?: Record<string, StoredFullText>;
  /** User-uploaded figure images, capped at 2 per paper, kept with the project across reloads. */
  figureUploads?: Record<string, UploadedFigure[]>;
  review: CitationCheck | null;
  oa: Record<string, { message: string; failed?: boolean }>;
  materials: ResultMaterial[];
  results: ResultsDraft | null;
  resultPapers: Paper[];
  workflow?: ThesisWorkflowState;
}

export function newProject(topic: string, mode: Project['mode'], options: Pick<Project, 'includeImports' | 'useS2' | 'imports'>): Project {
  return {
    id: crypto.randomUUID(), revision: 0, updatedAt: new Date().toISOString(), topic: topic.trim(), mode, ...options,
    stage: 0, status: 'ready', progress: '', activeAction: '', error: '', steering: '', overrides: {},
    queries: [], keywords: null,
    papers: [], excluded: [], searchedQueries: [], searchWarnings: [],
    screening: [], summaries: {}, deepNotes: {}, sectionNotes: {}, deepReads: {}, fullTexts: {}, figureUploads: {}, review: null, oa: {},
    materials: [], results: null, resultPapers: [],
    workflow: createDefaultWorkflow(topic, options.useS2, options.includeImports, options.imports.length > 0),
  };
}

export function getOverrides(project: Project): ProjectOverrides {
  return project.overrides ?? {};
}

export function hasStageOverride(project: Project, stage: number): boolean {
  const ov = getOverrides(project);
  switch (stage) {
    case 0:
      return Boolean(ov.keywords || ov.queries);
    case 1:
      return Boolean(ov.papers);
    case 2:
      return Boolean(ov.screening || project.screening.some((row) => row.userOverride));
    case 3:
      return Boolean(ov.summaries && Object.values(ov.summaries).some(Boolean));
    case 4:
      return Boolean(ov.review || (ov.reviewSections && Object.values(ov.reviewSections).some(Boolean)));
    default:
      return false;
  }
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

export function reorderScreening(screening: readonly Screening[], paperId: string, direction: 'up' | 'down'): Screening[] {
  const index = screening.findIndex((entry) => entry.paperId === paperId);
  if (index < 0) return [...screening];
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= screening.length) return [...screening];
  const next = [...screening];
  const moved = { ...next[index]!, userOverride: true };
  next[index] = next[target]!;
  next[target] = moved;
  return next;
}

export function addPaperToProject(project: Project, paper: Paper): Project {
  const exists = project.papers.some((item) => item.id === paper.id);
  const papers = exists ? project.papers : [paper, ...project.papers];
  const excluded = project.excluded.filter((id) => id !== paper.id);
  const hasScreening = project.screening.some((row) => row.paperId === paper.id);
  const selectedCount = project.screening.filter((row) => row.selected).length;
  const screening =
    project.screening.length > 0 && !hasScreening
      ? [
          {
            paperId: paper.id,
            score: 100,
            reason: '用户手动加入',
            selected: selectedCount < SELECT_LIMIT,
            userOverride: true,
          },
          ...project.screening,
        ]
      : project.screening;
  return {
    ...project,
    papers,
    excluded,
    screening,
    overrides: {
      ...getOverrides(project),
      papers: true,
      ...(project.screening.length > 0 ? { screening: true } : {}),
    },
  };
}

export interface InvalidateOptions {
  /**
   * When true (default), preserves user-edited/overridden summaries, screening overrides,
   * and user-edited review drafts so dirty edits are never silently overwritten.
   */
  preserveOverrides?: boolean;
}

export function invalidateStages(project: Project, from: number, options: InvalidateOptions = {}): Project {
  const preserve = options.preserveOverrides !== false;
  const ov = getOverrides(project);

  const nextPapers =
    from <= 1
      ? preserve
        ? project.papers.filter((p) => p.sources.includes('imported'))
        : []
      : project.papers;

  const nextScreening =
    from <= 2
      ? preserve
        ? project.screening.filter((row) => row.userOverride && nextPapers.some((p) => p.id === row.paperId))
        : []
      : project.screening;

  const nextSummaries =
    from <= 3
      ? preserve
        ? Object.fromEntries(
            Object.entries(project.summaries).filter(([paperId]) => Boolean(ov.summaries?.[paperId])),
          )
        : {}
      : project.summaries;

  const nextReview =
    from <= 4
      ? preserve && ov.review
        ? project.review
        : null
      : project.review;

  const nextOverrides: ProjectOverrides = preserve
    ? { ...ov }
    : {
        ...ov,
        ...(from <= 0 ? { keywords: false, queries: false } : {}),
        ...(from <= 1 ? { papers: false } : {}),
        ...(from <= 2 ? { screening: false } : {}),
        ...(from <= 3 ? { summaries: {} } : {}),
        ...(from <= 4 ? { review: false, reviewSections: {} } : {}),
      };

  return {
    ...project,
    stage: Math.min(from, project.stage),
    status: 'ready',
    progress: '',
    activeAction: '',
    error: '',
    overrides: nextOverrides,
    ...(from <= 1 ? { papers: nextPapers, excluded: [], searchedQueries: [], searchWarnings: [] } : {}),
    ...(from <= 2 ? { screening: nextScreening } : {}),
    ...(from <= 3 ? { summaries: nextSummaries } : {}),
    ...(from <= 4 ? { review: nextReview } : {}),
    ...(from <= 5 ? { oa: {} } : {}),
  };
}
