import type { SortKey } from '../types';
import type { Project } from './pipelineModel';
import type { SlideTemplateSelection } from './slideTemplates';

export const WORKFLOW_STAGES = ['ingest', 'search', 'typeset', 'visuals', 'quality', 'export'] as const;

export type WorkflowStageId = (typeof WORKFLOW_STAGES)[number];

export type WorkflowStageStatus =
  | 'pending'
  | 'ready'
  | 'running'
  | 'done'
  | 'skipped'
  | 'failed'
  | 'cancelled';

export type WorkflowSearchSourceId = 'openalex' | 'crossref' | 'semanticscholar' | 'imported';

export interface SearchSourceConfig {
  id: WorkflowSearchSourceId;
  enabled: boolean;
}

export interface AiSearchRecommendation {
  sources: WorkflowSearchSourceId[];
  rationale: string;
  suggestedQueries: string[];
  deepLinkNote: string;
  accepted?: boolean;
  source: 'ai' | 'heuristic';
}

export interface IngestItemSummary {
  materialId: string;
  name: string;
  kind: 'table' | 'figure' | 'draft' | 'note' | 'references';
  normalizedSummary: string;
  dataGaps: string[];
  userEdited?: boolean;
}

export interface IngestNormalized {
  cleanedTopic: string;
  objective: string;
  materialSummaries: IngestItemSummary[];
  candidateFindings: string[];
  dataGaps: string[];
  updatedAt: string;
  userEdited?: boolean;
}

export interface ThesisDraft {
  title: string;
  abstractZh: string;
  keywordsZh: string[];
  bodyMarkdown: string;
  corrections: string[];
  updatedAt: string;
  userEdited?: boolean;
}

export interface WorkflowTable {
  id: string;
  number: string;
  title: string;
  headers: string[];
  rows: string[][];
  note: string;
  sourceFile: string;
  userEdited?: boolean;
}

export interface ChartDatum {
  label: string;
  value: number;
}

export interface WorkflowFigure {
  id: string;
  number: string;
  title: string;
  caption: string;
  kind: 'uploaded' | 'chart';
  imageDataUrl?: string;
  chartType?: 'bar' | 'line';
  xLabel?: string;
  yLabel?: string;
  data?: ChartDatum[];
  sourceFile: string;
  placement: string;
  userEdited?: boolean;
}

export interface WorkflowSlide {
  id: string;
  title: string;
  bullets: string[];
  speakerNotes: string;
  figureId?: string;
  tableId?: string;
  layout: 'cover' | 'bullets' | 'visual' | 'summary' | 'comparison' | 'takeaway';
  userEdited?: boolean;
}

export type QualityIssueCategory =
  | 'unsupported-claim'
  | 'similar-passage'
  | 'missing-citation'
  | 'citation-error'
  | 'evidence-gap'
  | 'structure-clarity';

export interface QualityIssue {
  id: string;
  category: QualityIssueCategory;
  severity: 'high' | 'medium' | 'info';
  location: string;
  excerpt: string;
  detail: string;
  honestGuidance: string;
  similarityScore?: number;
  resolved: boolean;
  userNote?: string;
}

export interface QualityReport {
  checkedAt: string;
  issues: QualityIssue[];
  ethicalNotice: string;
  aiSummary?: string;
  userEdited?: boolean;
}

export interface ThesisWorkflowState {
  currentStage: number;
  stageStatuses: Record<WorkflowStageId, WorkflowStageStatus>;
  stageOverrides: Partial<Record<WorkflowStageId, boolean>>;
  ingest: IngestNormalized | null;
  searchPlan: {
    sources: SearchSourceConfig[];
    recommendation: AiSearchRecommendation | null;
    sort: SortKey;
  };
  thesis: ThesisDraft | null;
  tables: WorkflowTable[];
  figures: WorkflowFigure[];
  slides: WorkflowSlide[];
  slideTemplate?: SlideTemplateSelection;
  quality: QualityReport | null;
}

export const DEFAULT_QUALITY_ETHICAL_NOTICE =
  '本审校仅用于学术质量与引文规范自查（核验无文献支撑论断、提示高相似/重复段落、检查缺漏或越界引用），不提供任何「降AI / 绕过检测器」或「规避知网/维普/Turnitin 查重」功能。请作者在保留原意与真实引用的前提下自行修改。';

export function buildHeuristicSearchRecommendation(
  topic: string,
  hasImports: boolean,
): AiSearchRecommendation {
  const clean = topic.trim();
  const hasChinese = /[\u4e00-\u9fff]/.test(clean);
  const looksCsMl = /\b(llm|transformer|neural|deep learning|graph|nlp|benchmark|vision|diffusion)\b|大模型|机器学习|深度学习|神经网络/i.test(
    clean,
  );
  const sources: WorkflowSearchSourceId[] = hasImports
    ? ['imported', 'openalex', 'crossref', ...(looksCsMl ? (['semanticscholar'] as const) : [])]
    : ['openalex', 'crossref', ...(looksCsMl ? (['semanticscholar'] as const) : []), 'imported'];

  const rationale = hasChinese
    ? hasImports
      ? '检测到中文课题且已有导入题录：建议优先合并「已导入题录（含知网/RIS）」，并以 OpenAlex（摘要覆盖广）→ Crossref（DOI 核验）补充国际期刊文献。'
      : '检测到中文课题：建议以 OpenAlex（主，含部分中文与国际高被引文献）→ Crossref（辅）作为内置检索顺序，并通过下方「在知网中打开 / 在谷歌学术中打开」导出中文核心题录后导入。'
    : looksCsMl
      ? '检测到偏计算/AI 领域英文课题：建议 OpenAlex → Crossref 优先，并可按需启用 Semantic Scholar（注意免费限流）。'
      : '建议 OpenAlex（主，摘要与被引数据全）→ Crossref（辅，DOI 权威元数据）优先，按需配合导入题录。';

  const suggestedQueries = clean ? [clean] : [];
  const deepLinkNote = hasChinese
    ? '中文核心期刊建议点击下方「在知网中打开」手动检索并导出 EndNote/RIS 后导入（本工具绝不抓取知网或绕过付费墙）。'
    : '如需补充谷歌学术或知网收录文献，请点击下方官方深链手动检索并导出 BibTeX/RIS 导入。';

  return {
    sources,
    rationale,
    suggestedQueries,
    deepLinkNote,
    accepted: false,
    source: 'heuristic',
  };
}

export function createDefaultSearchSources(
  useS2: boolean,
  includeImports: boolean,
): SearchSourceConfig[] {
  return [
    { id: 'openalex', enabled: true },
    { id: 'crossref', enabled: true },
    { id: 'imported', enabled: includeImports },
    { id: 'semanticscholar', enabled: useS2 },
  ];
}

export function createDefaultWorkflow(
  topic: string,
  useS2: boolean,
  includeImports: boolean,
  hasImports = false,
): ThesisWorkflowState {
  return {
    currentStage: 0,
    stageStatuses: {
      ingest: 'ready',
      search: 'pending',
      typeset: 'pending',
      visuals: 'pending',
      quality: 'pending',
      export: 'pending',
    },
    stageOverrides: {},
    ingest: null,
    searchPlan: {
      sources: createDefaultSearchSources(useS2, includeImports),
      recommendation: buildHeuristicSearchRecommendation(topic, hasImports),
      sort: 'relevance',
    },
    thesis: null,
    tables: [],
    figures: [],
    slides: [],
    quality: null,
  };
}

export function ensureWorkflow(project: Project): ThesisWorkflowState {
  if (project.workflow) {
    return project.workflow;
  }
  const base = createDefaultWorkflow(
    project.topic,
    project.useS2,
    project.includeImports,
    project.imports.length > 0,
  );
  // Hydrate cleanly from legacy project progress if any.
  if (project.papers.length > 0) {
    base.stageStatuses.search = 'done';
    base.currentStage = Math.max(base.currentStage, 2);
  }
  if (project.review?.text.trim()) {
    base.thesis = {
      title: project.topic || '毕业论文草稿',
      abstractZh: '',
      keywordsZh: project.keywords?.chineseKeywords.slice(0, 5) ?? [],
      bodyMarkdown: project.review.text,
      corrections: [],
      updatedAt: project.updatedAt,
    };
    base.stageStatuses.typeset = 'done';
    base.currentStage = Math.max(base.currentStage, 3);
  }
  return base;
}

export function reorderSearchSources(
  sources: readonly SearchSourceConfig[],
  id: WorkflowSearchSourceId,
  direction: 'up' | 'down',
): SearchSourceConfig[] {
  const index = sources.findIndex((item) => item.id === id);
  if (index < 0) return [...sources];
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= sources.length) return [...sources];
  const next = [...sources];
  const moved = next[index]!;
  next[index] = next[target]!;
  next[target] = moved;
  return next;
}

export function applySearchRecommendation(
  current: readonly SearchSourceConfig[],
  recommendation: AiSearchRecommendation,
): SearchSourceConfig[] {
  const allIds: WorkflowSearchSourceId[] = ['openalex', 'crossref', 'imported', 'semanticscholar'];
  const recommendedSet = new Set(recommendation.sources);
  const ordered: WorkflowSearchSourceId[] = [
    ...recommendation.sources.filter((id) => allIds.includes(id)),
    ...allIds.filter((id) => !recommendedSet.has(id)),
  ];
  const map = new Map(current.map((item) => [item.id, item]));
  return ordered.map((id) => ({
    id,
    enabled: recommendedSet.has(id) ? true : Boolean(map.get(id)?.enabled && id !== 'semanticscholar'),
  }));
}

export function workflowStageIndex(stageId: WorkflowStageId): number {
  return WORKFLOW_STAGES.indexOf(stageId);
}

const FINISHED_STAGE_STATUS: ReadonlySet<WorkflowStageStatus> = new Set(['done', 'skipped']);

export interface WorkflowPrimaryAction {
  stageId: WorkflowStageId;
  /** `continue` when the open stage is already finished and a later stage still needs attention. */
  kind: 'run' | 'continue';
}

/**
 * The prominent action for the stage the user is looking at.
 * A finished stage moves forward. An unfinished stage runs itself,
 * so "approve & continue" cannot mark a search that never ran as done.
 */
export function resolveWorkflowPrimaryAction(
  wf: ThesisWorkflowState,
  openStageId: WorkflowStageId,
): WorkflowPrimaryAction {
  if (!FINISHED_STAGE_STATUS.has(wf.stageStatuses[openStageId])) {
    return { stageId: openStageId, kind: 'run' };
  }
  const openIdx = workflowStageIndex(openStageId);
  for (let index = openIdx + 1; index < WORKFLOW_STAGES.length; index += 1) {
    const stageId = WORKFLOW_STAGES[index]!;
    if (!FINISHED_STAGE_STATUS.has(wf.stageStatuses[stageId])) {
      return { stageId, kind: 'continue' };
    }
  }
  return { stageId: openStageId, kind: 'run' };
}

/** Saved queries win. Otherwise the recommended queries, then the topic itself. */
export function plannedSearchQueries(project: Pick<Project, 'queries' | 'topic' | 'workflow'>): string[] {
  const saved = project.queries.map((item) => item.trim()).filter(Boolean);
  const source = saved.length
    ? saved
    : (project.workflow?.searchPlan.recommendation?.suggestedQueries ?? [])
        .map((item) => item.trim())
        .filter(Boolean);
  const unique = [...new Set(source)];
  if (unique.length > 0) return unique.slice(0, 6);
  const topic = project.topic.trim();
  return topic ? [topic] : [];
}

/** Literature search has not produced a result the author can approve yet. */
export function searchNeedsReview(wf: ThesisWorkflowState): boolean {
  const status = wf.stageStatuses.search;
  return !FINISHED_STAGE_STATUS.has(status) && status !== 'running';
}

export function hasWorkflowStageOverride(project: Project, stageId: WorkflowStageId): boolean {
  const wf = ensureWorkflow(project);
  if (wf.stageOverrides[stageId]) return true;
  if (stageId === 'ingest') return Boolean(wf.ingest?.userEdited);
  if (stageId === 'search') {
    return Boolean(
      project.overrides?.keywords ||
        project.overrides?.queries ||
        project.overrides?.papers ||
        project.overrides?.screening ||
        project.screening.some((row) => row.userOverride),
    );
  }
  if (stageId === 'typeset') return Boolean(wf.thesis?.userEdited || project.overrides?.review);
  if (stageId === 'visuals') {
    return (
      wf.tables.some((t) => t.userEdited) ||
      wf.figures.some((f) => f.userEdited) ||
      wf.slides.some((s) => s.userEdited)
    );
  }
  if (stageId === 'quality') return Boolean(wf.quality?.userEdited);
  return false;
}

export function markWorkflowStageSkipped(project: Project, stageId: WorkflowStageId): Project {
  const wf = ensureWorkflow(project);
  const idx = workflowStageIndex(stageId);
  const nextIdx = Math.min(WORKFLOW_STAGES.length - 1, Math.max(wf.currentStage, idx + 1));
  const nextId = WORKFLOW_STAGES[nextIdx];
  const nextStatuses: Record<WorkflowStageId, WorkflowStageStatus> = {
    ...wf.stageStatuses,
    [stageId]: 'skipped',
  };
  if (nextId && nextId !== stageId && nextStatuses[nextId] === 'pending') {
    nextStatuses[nextId] = 'ready';
  }
  return {
    ...project,
    status: idx === WORKFLOW_STAGES.length - 1 ? 'done' : 'ready',
    progress: `已跳过阶段：${stageId}`,
    error: '',
    workflow: {
      ...wf,
      currentStage: Math.min(WORKFLOW_STAGES.length, Math.max(wf.currentStage, idx + 1)),
      stageStatuses: nextStatuses,
    },
  };
}

export function markWorkflowStageApproved(project: Project, stageId: WorkflowStageId): Project {
  const wf = ensureWorkflow(project);
  const idx = workflowStageIndex(stageId);
  const nextIdx = idx + 1;
  const nextStatuses: Record<WorkflowStageId, WorkflowStageStatus> = {
    ...wf.stageStatuses,
    [stageId]: 'done',
  };
  const nextId = WORKFLOW_STAGES[nextIdx];
  if (nextId && nextStatuses[nextId] === 'pending') {
    nextStatuses[nextId] = 'ready';
  }
  return {
    ...project,
    status: nextIdx >= WORKFLOW_STAGES.length ? 'done' : 'ready',
    error: '',
    workflow: {
      ...wf,
      currentStage: Math.max(wf.currentStage, nextIdx),
      stageStatuses: nextStatuses,
    },
  };
}

export function resetWorkflowStage(
  project: Project,
  stageId: WorkflowStageId,
  preserveOverrides: boolean,
): Project {
  const wf = ensureWorkflow(project);
  const nextOverrides = preserveOverrides
    ? { ...wf.stageOverrides }
    : { ...wf.stageOverrides, [stageId]: false };

  let nextIngest = wf.ingest;
  let nextThesis = wf.thesis;
  let nextTables = wf.tables;
  let nextFigures = wf.figures;
  let nextSlides = wf.slides;
  let nextQuality = wf.quality;

  if (stageId === 'ingest' && (!preserveOverrides || !wf.ingest?.userEdited)) {
    nextIngest = null;
  }
  if (stageId === 'typeset' && (!preserveOverrides || !wf.thesis?.userEdited)) {
    nextThesis = null;
  }
  if (stageId === 'visuals') {
    nextTables = preserveOverrides ? wf.tables.filter((t) => t.userEdited) : [];
    nextFigures = preserveOverrides ? wf.figures.filter((f) => f.userEdited) : [];
    nextSlides = preserveOverrides ? wf.slides.filter((s) => s.userEdited) : [];
  }
  if (stageId === 'quality' && (!preserveOverrides || !wf.quality?.userEdited)) {
    nextQuality = null;
  }

  return {
    ...project,
    status: 'ready',
    error: '',
    workflow: {
      ...wf,
      currentStage: workflowStageIndex(stageId),
      stageStatuses: {
        ...wf.stageStatuses,
        [stageId]: 'ready',
      },
      stageOverrides: nextOverrides,
      ingest: nextIngest,
      thesis: nextThesis,
      tables: nextTables,
      figures: nextFigures,
      slides: nextSlides,
      quality: nextQuality,
    },
  };
}
