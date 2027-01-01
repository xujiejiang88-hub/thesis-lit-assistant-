import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { useProjects } from '../hooks/useProjects';
import { useI18n, type MessageKey } from '../i18n';
import { formatBibTeXList } from '../lib/bibtex';
import { copyText, downloadBlob, downloadText } from '../lib/download';
import { cnkiSearchUrl, doiUrl, googleScholarSearchUrl, paperLandingUrl } from '../lib/externalLinks';
import { formatGbtList } from '../lib/gbt7714';
import { describeActiveBackend } from '../lib/llm';
import { matchResults } from '../lib/matcher';
import { deepenPaper, deepenSection, regenerateReviewSection } from '../lib/pipelineAi';
import {
  addPaperToProject,
  getOverrides,
  newProject,
  projectReferences,
  reorderScreening,
  screenedPapers,
  SELECT_LIMIT,
  type Project,
} from '../lib/pipelineModel';
import { exportSlidesPptx } from '../lib/pptxExport';
import { importPptxTemplate } from '../lib/pptxTemplateImport';
import type { PromptSettings } from '../lib/prompts';
import { supportsVision, type LlmConfig } from '../lib/providers';
import { getCurrentQualityReview } from '../lib/qualityReview';
import { loadMaterial } from '../lib/resultFiles';
import type { ResultMaterial } from '../lib/resultsModel';
import {
  parseReviewSections,
  replaceReviewSection,
  serializeReviewSections,
  verifyReview,
} from '../lib/review';
import { formatRis } from '../lib/ris';
import { sortPapers } from '../lib/search';
import { getSlideTemplate, SLIDE_TEMPLATES, type SlideTemplateId } from '../lib/slideTemplates';
import { safeHttpUrl } from '../lib/text';
import { resolveWorkflowAi, WORKFLOW_AI_ENGINES, type WorkflowAiRouting } from '../lib/workflowAi';
import { analyzeReading, cachePdfBytes, prepareReading, storedFromUpload } from '../lib/deepRead';
import { estimateDeepReadCost, type DeepReadLimits } from '../lib/deepReadPlan';
import { isPdfBytes } from '../lib/fullText';
import { putUploadedPdf } from '../lib/projectDb';
import { generateAiSearchRecommendation, runThesisWorkflow } from '../lib/thesisWorkflow';
import { renderChartSvg, svgToDataUrl } from '../lib/visuals';
import {
  buildAiCollabPackageZip,
  buildAiHandoffJson,
  buildAiHandoffMarkdown,
  buildFormalPackageZip,
  buildFormalThesisDocx,
  buildFormalThesisMarkdown,
} from '../lib/workflowExports';
import {
  applySearchRecommendation,
  ensureWorkflow,
  hasWorkflowStageOverride,
  markWorkflowStageApproved,
  markWorkflowStageSkipped,
  plannedSearchQueries,
  reorderSearchSources,
  resetWorkflowStage,
  resolveWorkflowPrimaryAction,
  searchNeedsReview,
  WORKFLOW_STAGES,
  type QualityIssueCategory,
  type WorkflowFigure,
  type WorkflowSearchSourceId,
  type WorkflowSlide,
  type WorkflowStageId,
  type WorkflowTable,
} from '../lib/workflowModel';
import type { DeepRead, Paper, PaperSummary, SortKey } from '../types';
import { Button } from './Button';

type Workspace = ReturnType<typeof useProjects>;

const STAGE_META: readonly { id: WorkflowStageId; titleKey: MessageKey; descKey: MessageKey }[] = [
  { id: 'ingest', titleKey: 'wfStageIngest', descKey: 'wfStageIngestDesc' },
  { id: 'search', titleKey: 'wfStageSearch', descKey: 'wfStageSearchDesc' },
  { id: 'typeset', titleKey: 'wfStageTypeset', descKey: 'wfStageTypesetDesc' },
  { id: 'visuals', titleKey: 'wfStageVisuals', descKey: 'wfStageVisualsDesc' },
  { id: 'quality', titleKey: 'wfStageQuality', descKey: 'wfStageQualityDesc' },
  { id: 'export', titleKey: 'wfStageExport', descKey: 'wfStageExportDesc' },
];

const TOPIC_EXAMPLES = [
  'CO2 电催化还原 铜基催化剂',
  '不同吸收剂对胺法捕集 CO₂ 的影响',
  '锂离子电池正极材料表面包覆改性',
  '渗透汽化膜有机溶剂脱水分离',
];

const STEERING_PRESETS = [
  '重点对比不同方法的效果与机理',
  '突出近五年研究进展与分歧',
  '行文更学术精炼，避免逐篇罗列',
  '强化实验局限性与本课题切入点',
];

const CATEGORY_KEY: Record<QualityIssueCategory, MessageKey> = {
  'unsupported-claim': 'wfQualityCatUnsupported',
  'similar-passage': 'wfQualityCatSimilar',
  'missing-citation': 'wfQualityCatMissingCite',
  'citation-error': 'wfQualityCatCiteErr',
  'evidence-gap': 'wfQualityCatEvidenceGap',
  'structure-clarity': 'wfQualityCatStructure',
};

interface Props {
  workspace: Workspace;
  config: LlmConfig;
  bridgeEngine?: string | null;
  aiRouting?: WorkflowAiRouting;
  prompts: PromptSettings;
  email: string;
  deepReadLimits: DeepReadLimits;
  libraryPapers: Paper[];
  libraryImports: Paper[];
  onSettings: () => void;
  onImport: () => void;
  onSave: (paper: Paper, summary?: PaperSummary) => void;
  onPreviewPdf?: (paper: Paper, url: string) => void;
}

export function ThesisWorkflowView({
  workspace,
  config,
  bridgeEngine = null,
  aiRouting,
  prompts,
  email,
  deepReadLimits,
  libraryPapers,
  libraryImports,
  onSettings,
  onImport,
  onSave,
  onPreviewPdf,
}: Props) {
  const { t } = useI18n();
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<Project['mode']>('step');
  const [includeImports, setIncludeImports] = useState(true);
  const [useS2, setUseS2] = useState(false);
  const [initialMaterials, setInitialMaterials] = useState<ResultMaterial[]>([]);
  const [fileLoading, setFileLoading] = useState(false);
  const [inputError, setInputError] = useState('');
  const [liveAction, setLiveAction] = useState('');
  const [pauseQueued, setPauseQueued] = useState(false);
  const [activePanel, setActivePanel] = useState<WorkflowStageId | null>(null);
  const [confirmRerun, setConfirmRerun] = useState<WorkflowStageId | null>(null);
  const [confirmSlides, setConfirmSlides] = useState(false);
  const [paperSort, setPaperSort] = useState<SortKey>('relevance');
  const [paperFilterText, setPaperFilterText] = useState('');
  const [reviewMode, setReviewMode] = useState<'outline' | 'markdown'>('outline');
  const [sectionPrompts, setSectionPrompts] = useState<Record<number, string>>({});
  const [itemBusy, setItemBusy] = useState<string | null>(null);
  const [itemError, setItemError] = useState('');
  const [deepPick, setDeepPick] = useState<string[]>([]);
  const [exportBusy, setExportBusy] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const [steeringInput, setSteeringInput] = useState<string | null>(null);

  const pauseRequestedRef = useRef(false);
  const steeringRef = useRef('');
  const stageAnchorRef = useRef<HTMLElement | null>(null);
  const scrollReadyRef = useRef(false);

  const { project, projects, busy, loading, storageError, edit, execute } = workspace;
  const wf = project ? ensureWorkflow(project) : null;
  const activeSteering = steeringInput ?? project?.steering ?? '';
  steeringRef.current = activeSteering;
  const backendLabel = describeActiveBackend(config, bridgeEngine);
  const anyBusy = busy || Boolean(itemBusy) || fileLoading;

  function patchWorkflow(
    change: (currentWf: ReturnType<typeof ensureWorkflow>, current: Project) => Partial<ReturnType<typeof ensureWorkflow>>,
    projectPatch?: (current: Project) => Partial<Project>,
  ) {
    edit((current) => {
      const currentWf = ensureWorkflow(current);
      const nextWf = { ...currentWf, ...change(currentWf, current) };
      return {
        ...current,
        ...(projectPatch ? projectPatch(current) : {}),
        workflow: nextWf,
      };
    });
  }

  async function readFilesToMaterials(files: File[], target: 'initial' | 'project') {
    setFileLoading(true);
    setItemError('');
    const items: ResultMaterial[] = [];
    const errors: string[] = [];
    for (const file of files.slice(0, 12)) {
      try {
        items.push(await loadMaterial(file));
      } catch (error) {
        errors.push(`${file.name} · ${error instanceof Error ? error.message : t('resultsViewReadFailed')}`);
      }
    }
    if (files.length > 12) errors.push(t('resultsViewTooManyFiles'));
    if (target === 'initial') {
      setInitialMaterials((prev) => [...prev, ...items]);
    } else if (items.length) {
      edit((current) => ({
        ...current,
        materials: [...current.materials, ...items],
      }));
    }
    if (errors.length) setItemError(errors.join('\n'));
    setFileLoading(false);
  }

  function runFrom(
    stageId: WorkflowStageId,
    opts?: { projectId?: string; forceStages?: WorkflowStageId[]; singleStageOnly?: boolean; generateSlides?: boolean },
  ) {
    pauseRequestedRef.current = false;
    setPauseQueued(false);
    setConfirmRerun(null);
    setConfirmSlides(false);
    setItemError('');
    setInputError('');
    return execute(async (snapshot, signal, save) => {
      const prepared =
        steeringRef.current !== (snapshot.steering ?? '')
          ? await save({ ...snapshot, steering: steeringRef.current })
          : snapshot;
      try {
        await runThesisWorkflow(prepared, stageId, config, email, signal, save, {
          prompts,
          aiRouting,
          getSteering: () => steeringRef.current,
          shouldPauseAfterStage: () => pauseRequestedRef.current,
          forceStages: opts?.forceStages ? new Set(opts.forceStages) : undefined,
          singleStageOnly: opts?.singleStageOnly,
          generateSlides: opts?.generateSlides,
          backendLabel,
          onAction: (message) => setLiveAction(message),
        });
      } finally {
        setLiveAction('');
        pauseRequestedRef.current = false;
        setPauseQueued(false);
      }
    }, opts?.projectId);
  }

  function startProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic.trim()) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const prepareOnly = submitter instanceof HTMLButtonElement && submitter.value === 'prepare';
    setInputError('');
    const next = newProject(topic, mode, { includeImports, useS2, imports: libraryImports });
    next.materials = initialMaterials;
    workspace.create(next);
    setInitialMaterials([]);
    setSteeringInput('');
    setActivePanel(null);
    if (!prepareOnly) {
      void runFrom('ingest', { projectId: next.id });
    }
  }

  function requestRerun(stageId: WorkflowStageId) {
    if (!project || anyBusy) return;
    if (hasWorkflowStageOverride(project, stageId)) {
      setConfirmRerun(stageId);
      return;
    }
    executeRerun(stageId, false);
  }

  function executeRerun(stageId: WorkflowStageId, overwriteOverrides: boolean) {
    if (!project || anyBusy) return;
    setConfirmRerun(null);
    setItemError('');
    void execute(async (snapshot, signal, save) => {
      const reset = resetWorkflowStage(snapshot, stageId, !overwriteOverrides);
      const saved = await save({ ...reset, steering: steeringRef.current });
      try {
        await runThesisWorkflow(saved, stageId, config, email, signal, save, {
          prompts,
          aiRouting,
          getSteering: () => steeringRef.current,
          shouldPauseAfterStage: () => pauseRequestedRef.current,
          forceStages: overwriteOverrides ? new Set([stageId]) : undefined,
          singleStageOnly: true,
          backendLabel,
          onAction: (message) => setLiveAction(message),
        });
      } finally {
        setLiveAction('');
      }
    });
  }

  function skipStage(stageId: WorkflowStageId) {
    if (!project || anyBusy) return;
    setConfirmRerun(null);
    edit((current) => markWorkflowStageSkipped(current, stageId));
    const idx = WORKFLOW_STAGES.indexOf(stageId);
    const nextId = WORKFLOW_STAGES[idx + 1];
    if (nextId) setActivePanel(nextId);
  }

  function approveAndContinue(stageId: WorkflowStageId) {
    if (!project || !wf || anyBusy) return;
    setConfirmRerun(null);
    const status = wf.stageStatuses[stageId];
    if (status !== 'done' && status !== 'skipped') {
      setActivePanel(stageId);
      void runFrom(stageId, { singleStageOnly: project.mode === 'step' });
      return;
    }
    const idx = WORKFLOW_STAGES.indexOf(stageId);
    const nextId = WORKFLOW_STAGES[idx + 1];
    if (nextId === 'search' && searchNeedsReview(wf)) {
      setActivePanel('search');
      return;
    }
    void execute(async (snapshot, signal, save) => {
      const approved = await save({
        ...markWorkflowStageApproved(snapshot, stageId),
        steering: steeringRef.current,
      });
      if (!nextId) return;
      setActivePanel(nextId);
      try {
        await runThesisWorkflow(approved, nextId, config, email, signal, save, {
          prompts,
          aiRouting,
          getSteering: () => steeringRef.current,
          shouldPauseAfterStage: () => pauseRequestedRef.current,
          backendLabel,
          onAction: (message) => setLiveAction(message),
        });
      } finally {
        setLiveAction('');
        pauseRequestedRef.current = false;
        setPauseQueued(false);
      }
    });
  }

  function fillPlannedQueries() {
    if (!project || anyBusy) return;
    const queries = plannedSearchQueries(project);
    if (!queries.length) return;
    edit((current) => {
      const currentWf = ensureWorkflow(current);
      return {
        ...current,
        queries,
        overrides: { ...getOverrides(current), queries: true },
        workflow: {
          ...currentWf,
          stageOverrides: { ...currentWf.stageOverrides, search: true },
        },
      };
    });
  }

  async function refreshAiSearchRec() {
    if (!project || anyBusy) return;
    if (!(aiRouting?.routes.search ? aiRouting.bridgeConfig : config).apiKey.trim()) {
      setItemError(t('pipelineNeedKeyResume'));
      onSettings();
      return;
    }
    setItemBusy('ai-rec');
    setItemError('');
    try {
      await execute(async (current, signal, save) => {
        const assigned = await resolveWorkflowAi('search', aiRouting, signal);
        setLiveAction(`正在通过 ${assigned?.label ?? backendLabel} 生成 [AI推荐] 文献源顺序与检索词…`);
        const rec = await generateAiSearchRecommendation({
          config: assigned?.config ?? config,
          project: current,
          prompts,
          steering: steeringRef.current,
          signal,
        });
        const curWf = ensureWorkflow(current);
        await save({
          ...current,
          workflow: { ...curWf, searchPlan: { ...curWf.searchPlan, recommendation: rec } },
        });
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : '生成推荐失败，请重试。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  const basisLabel = (read: DeepRead) => {
    if (read.basis === 'abstract') return t('wfDeepBasisAbstract');
    if (read.basis !== 'full-text' && read.basis !== 'full-text+figures') return t('wfDeepBasisTitle');
    const readCount = read.pagesRead ?? read.pageCount ?? 0;
    const total = read.pageCount ?? readCount;
    const truncated = Boolean(read.truncated) && total > readCount && readCount > 0;
    if (!readCount) return t(read.basis === 'full-text+figures' ? 'wfDeepBasisFiguresPlain' : 'wfDeepBasisFullPlain');
    const scope = truncated
      ? t('wfDeepReadPagesTruncated', { read: readCount, total })
      : t('wfDeepReadPages', { pages: readCount });
    return t(read.basis === 'full-text+figures' ? 'wfDeepBasisFigures' : 'wfDeepBasisFull', { scope });
  };

  async function uploadDeepPdf(paperId: string, file: File) {
    if (!project) return;
    if (file.size > 12_000_000) {
      setItemError(t('wfDeepReadPdfTooBig'));
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isPdfBytes(bytes)) {
      setItemError(t('wfDeepReadNotPdf'));
      return;
    }
    setItemBusy(`pdf:${paperId}`);
    setItemError('');
    try {
      cachePdfBytes(paperId, bytes);
      const stored = await storedFromUpload(file.name, bytes, deepReadLimits.maxPages);
      const projectId = project.id;
      try {
        await putUploadedPdf(projectId, paperId, bytes);
      } catch (error) {
        setItemError(error instanceof Error ? error.message : t('wfDeepReadFailed'));
      }
      edit((current) => {
        const reads = { ...(current.deepReads ?? {}) };
        delete reads[paperId];
        return {
          ...current,
          fullTexts: { ...(current.fullTexts ?? {}), [paperId]: stored },
          deepReads: reads,
        };
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : t('wfDeepReadNotPdf'));
    } finally {
      setItemBusy(null);
    }
  }

  function uploadDeepFigure(paperId: string, file: File) {
    if (!/^image\/(?:png|jpeg|webp)$/.test(file.type)) {
      setItemError(t('wfDeepReadFigureType'));
      return;
    }
    if (file.size > 200_000) {
      setItemError(t('wfDeepReadFigureTooBig'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      if (!/^data:image\/(?:png|jpeg|webp);base64,/i.test(dataUrl) || dataUrl.length > 300_000) {
        setItemError(t('wfDeepReadFigureTooBig'));
        return;
      }
      edit((current) => {
        const existing = current.figureUploads?.[paperId] ?? [];
        const next = [...existing, { dataUrl, caption: file.name.slice(0, 120) }].slice(-2);
        return { ...current, figureUploads: { ...(current.figureUploads ?? {}), [paperId]: next } };
      });
    };
    reader.readAsDataURL(file);
  }

  async function runDeepReads() {
    if (!project || anyBusy || deepPick.length === 0) return;
    const ids = [...deepPick];
    setItemBusy('deep-read');
    setItemError('');
    try {
      await execute(async (current, signal, save) => {
        let next = current;
        for (const id of ids) {
          signal.throwIfAborted();
          const paper = next.papers.find((item) => item.id === id);
          if (!paper) continue;
          setLiveAction(t('wfDeepReadRunning', { title: paper.title.slice(0, 36) }));
          const images = next.figureUploads?.[id] ?? [];
          const prepared = await prepareReading({
            paper,
            email,
            stored: next.fullTexts?.[id] ?? null,
            figureImages: images,
            limits: deepReadLimits,
            signal,
            projectId: next.id,
            needPageImages: supportsVision(config) && deepReadLimits.maxImages > 0,
          });
          const read = await analyzeReading({
            config,
            topic: next.topic,
            paper,
            prepared,
            figureImages: images,
            userFindings: ensureWorkflow(next).ingest?.candidateFindings ?? [],
            limits: deepReadLimits,
            signal,
            onProgress: (progress) => setLiveAction(t('wfDeepReadProgress', {
              title: paper.title.slice(0, 28),
              page: progress.page,
              pageCount: progress.pageCount,
              chunk: progress.chunk,
              chunkCount: progress.chunkCount,
            })),
          });
          next = await save({
            ...next,
            fullTexts: prepared.stored ? { ...(next.fullTexts ?? {}), [id]: prepared.stored } : next.fullTexts,
            deepReads: { ...(next.deepReads ?? {}), [id]: read },
          });
        }
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : t('wfDeepReadFailed'));
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  function patchDeepRead(paperId: string, patch: Partial<DeepRead>) {
    edit((current) => {
      const existing = current.deepReads?.[paperId];
      if (!existing) return current;
      return {
        ...current,
        deepReads: {
          ...(current.deepReads ?? {}),
          [paperId]: { ...existing, ...patch, userEdited: true, updatedAt: new Date().toISOString() },
        },
      };
    });
  }

  async function runEvidenceMatching() {
    if (!project || anyBusy) return;
    if (!config.apiKey.trim()) {
      setItemError(t('resultsViewNeedBackend'));
      onSettings();
      return;
    }
    setItemBusy('match-evidence');
    setItemError('');
    try {
      await execute(async (current, signal, save) => {
        const output = await matchResults(current, config, email, signal, setLiveAction);
        signal.throwIfAborted();
        await save({ ...current, ...output });
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : '成果与文献匹配失败，请重试。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  async function runDeepenOnePaper(paper: Paper) {
    if (!project || anyBusy) return;
    if (!config.apiKey.trim()) {
      setItemError(t('pipelineNeedKeyResume'));
      onSettings();
      return;
    }
    setItemBusy(`deep:${paper.id}`);
    setItemError('');
    setLiveAction(`正在基于真实摘要精读《${paper.title.slice(0, 32)}》…`);
    try {
      await execute(async (current, signal, save) => {
        const note = await deepenPaper({
          config,
          topic: current.topic,
          paper,
          oaText: current.fullTexts?.[paper.id]?.text,
          prompts,
          steering: steeringRef.current,
          signal,
        });
        await save({
          ...current,
          deepNotes: { ...(current.deepNotes ?? {}), [paper.id]: note },
        });
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : '单篇精读失败。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  function editThesisMarkdown(current: Project, nextMarkdown: string): Project {
    const refs = screenedPapers(current).length ? screenedPapers(current) : projectReferences(current);
    const checked = verifyReview(nextMarkdown, refs);
    const curWf = ensureWorkflow(current);
    const curThesis = curWf.thesis ?? {
      title: current.topic,
      abstractZh: '',
      keywordsZh: [],
      bodyMarkdown: '',
      corrections: [],
      updatedAt: new Date().toISOString(),
    };
    return {
      ...current,
      overrides: { ...getOverrides(current), review: true },
      review: { ...checked, text: nextMarkdown },
      workflow: {
        ...curWf,
        stageOverrides: { ...curWf.stageOverrides, typeset: true },
        thesis: {
          ...curThesis,
          bodyMarkdown: nextMarkdown,
          updatedAt: new Date().toISOString(),
          userEdited: true,
        },
      },
    };
  }

  async function runRestyleSection(sectionIndex: number, heading: string, body: string, allHeadings: string[]) {
    if (!project || anyBusy) return;
    if (!(aiRouting?.routes.typeset ? aiRouting.bridgeConfig : config).apiKey.trim()) {
      setItemError(t('pipelineNeedKeyResume'));
      onSettings();
      return;
    }
    setItemBusy(`restyle:${sectionIndex}`);
    setItemError('');
    try {
      await execute(async (current, signal, save) => {
        const curWf = ensureWorkflow(current);
        const curMd = curWf.thesis?.bodyMarkdown || current.review?.text || '';
        if (!curMd) return;
        const assigned = await resolveWorkflowAi('typeset', aiRouting, signal);
        setLiveAction(`正在通过 ${assigned?.label ?? backendLabel} 改写小节「${heading}」并执行引文门控…`);
        const refs = screenedPapers(current).length ? screenedPapers(current) : projectReferences(current);
        const next = await regenerateReviewSection({
          config: assigned?.config ?? config,
          topic: current.topic,
          heading,
          currentBody: body,
          otherHeadings: allHeadings.filter((_, idx) => idx !== sectionIndex),
          papers: refs,
          summaries: current.summaries,
          sectionInstruction: sectionPrompts[sectionIndex],
          prompts,
          steering: steeringRef.current,
          signal,
        });
        const merged = replaceReviewSection(curMd, sectionIndex, next.heading, next.body);
        await save(editThesisMarkdown(current, merged));
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : '单节改写失败，请重试。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  async function runDeepenOneSection(heading: string, body: string) {
    if (!project || anyBusy) return;
    if (!config.apiKey.trim()) {
      setItemError(t('pipelineNeedKeyResume'));
      onSettings();
      return;
    }
    setItemBusy(`deep-sec:${heading}`);
    setItemError('');
    setLiveAction(`正在基于真实文献摘要加深「${heading}」…`);
    try {
      await execute(async (current, signal, save) => {
        const refs = screenedPapers(current).length ? screenedPapers(current) : projectReferences(current);
        const note = await deepenSection({
          config,
          topic: current.topic,
          heading,
          sectionBody: body,
          papers: refs,
          summaries: current.summaries,
          prompts,
          steering: steeringRef.current,
          signal,
        });
        await save({
          ...current,
          sectionNotes: { ...(current.sectionNotes ?? {}), [heading]: note },
        });
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : '本节加深失败。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  async function replaceFigureImage(figureId: string, file: File) {
    if (!/^image\/(?:png|jpeg|webp|gif)$/.test(file.type)) {
      setItemError('请上传 PNG、JPEG、WebP 或 GIF 格式的图片。');
      return;
    }
    if (file.size > 2_000_000) {
      setItemError('替换图片超过 2 MB，请压缩后再上传。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      patchWorkflow((curWf) => ({
        stageOverrides: { ...curWf.stageOverrides, visuals: true },
        figures: curWf.figures.map((fig) =>
          fig.id === figureId
            ? { ...fig, kind: 'uploaded', imageDataUrl: dataUrl, sourceFile: file.name, userEdited: true }
            : fig,
        ),
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleExport(kind: string) {
    if (!project || !wf) return;
    setExportBusy(kind);
    setExportNotice('');
    try {
      const refs = projectReferences(project);
      if (kind === 'formal-zip') {
        downloadBlob('正式版-论文交付包.zip', await buildFormalPackageZip(project));
      } else if (kind === 'formal-docx') {
        downloadBlob('thesis-formal.docx', await buildFormalThesisDocx(project));
      } else if (kind === 'formal-md') {
        downloadText('thesis-formal.md', buildFormalThesisMarkdown(project), 'text/markdown;charset=utf-8');
      } else if (kind === 'pptx') {
        const blob = await exportSlidesPptx({
          title: wf.thesis?.title || project.topic,
          topic: project.topic,
          slides: wf.slides,
          figures: wf.figures,
          tables: wf.tables,
          slideTemplate: wf.slideTemplate,
        });
        downloadBlob('defense-slides.pptx', blob);
      } else if (kind === 'collab-zip') {
        downloadBlob('AI协作版-交接包.zip', await buildAiCollabPackageZip(project));
      } else if (kind === 'collab-json') {
        const json = JSON.stringify(buildAiHandoffJson(project), null, 2);
        downloadText('ai-handoff.json', json, 'application/json;charset=utf-8');
      } else if (kind === 'collab-md') {
        downloadText('ai-handoff.md', buildAiHandoffMarkdown(project), 'text/markdown;charset=utf-8');
      } else if (kind === 'copy-prompt') {
        const handoff = buildAiHandoffJson(project);
        await copyText(handoff.continuationPrompt);
        setExportNotice(t('wfExportPromptCopied'));
      } else if (kind === 'gbt') {
        downloadText('references-gbt7714.txt', formatGbtList(refs), 'text/plain;charset=utf-8');
      } else if (kind === 'bib') {
        downloadText('references.bib', formatBibTeXList(refs), 'text/plain;charset=utf-8');
      } else if (kind === 'ris') {
        downloadText('references.ris', formatRis(refs), 'text/plain;charset=utf-8');
      }
    } catch (error) {
      setExportNotice(t('exportFailed', { reason: error instanceof Error ? error.message : t('exportRetry') }));
    } finally {
      setExportBusy('');
    }
  }

  async function uploadSlideTemplate(file: File) {
    if (!project || anyBusy) return;
    const projectId = project.id;
    setFileLoading(true);
    setItemError('');
    try {
      const slideTemplate = await importPptxTemplate(file);
      patchWorkflow((_, current) => current.id === projectId ? { slideTemplate } : {});
    } catch (error) {
      setItemError(error instanceof Error ? error.message : t('wfPptTemplateReadError'));
    } finally {
      setFileLoading(false);
    }
  }

  const selected = project ? screenedPapers(project) : [];
  const storedForEstimate = selected.map((paper) => project?.fullTexts?.[paper.id]).find((item) => item?.pages.length);
  const deepReadEstimate = estimateDeepReadCost({
    pageCount: storedForEstimate?.pages.length ?? null,
    textChars: storedForEstimate?.text.length,
    maxPages: deepReadLimits.maxPages,
    maxImages: deepReadLimits.maxImages,
  });
  const refs = project ? projectReferences(project) : [];
  const projectPaperIds = new Set(project?.papers.map((p) => p.id) ?? []);
  const addableLibraryPapers = libraryPapers.filter((p) => !projectPaperIds.has(p.id));
  const currentStageId: WorkflowStageId = wf
    ? WORKFLOW_STAGES[Math.min(wf.currentStage, WORKFLOW_STAGES.length - 1)] ?? 'ingest'
    : 'ingest';
  const openPanel: WorkflowStageId = activePanel ?? currentStageId;
  const primaryAction = wf ? resolveWorkflowPrimaryAction(wf, openPanel) : null;
  const savedQueryLines = project?.queries.map((item) => item.trim()).filter(Boolean) ?? [];
  const plannedQueries = project ? plannedSearchQueries(project) : [];
  const queryPreviewFull = plannedQueries.join(' / ');
  const queryPreview = queryPreviewFull.length > 160 ? `${queryPreviewFull.slice(0, 160)}…` : queryPreviewFull;
  const showSearchFallback = openPanel === 'search' && savedQueryLines.length === 0 && queryPreview.length > 0;

  useEffect(() => {
    const projectId = project?.id ?? '';
    if (!projectId) {
      scrollReadyRef.current = false;
      return;
    }
    if (!scrollReadyRef.current) {
      scrollReadyRef.current = true;
      return;
    }
    if (busy) return;
    stageAnchorRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [project?.id, openPanel, busy]);

  function onPrimaryRun() {
    if (!project || !wf || anyBusy) return;
    const action = resolveWorkflowPrimaryAction(wf, openPanel);
    const reviewSearch = action.kind === 'continue' && action.stageId === 'search' && searchNeedsReview(wf);
    setActivePanel(action.stageId);
    if (reviewSearch) return;
    void runFrom(action.stageId, { singleStageOnly: project.mode === 'step' });
  }

  const completedCount = wf
    ? WORKFLOW_STAGES.filter((id) => wf.stageStatuses[id] === 'done' || wf.stageStatuses[id] === 'skipped').length
    : 0;
  const activeStatusMessage = liveAction || project?.activeAction || '';
  const externalQuery =
    project?.queries.find((q) => q.trim()) ||
    wf?.searchPlan.recommendation?.suggestedQueries[0] ||
    project?.topic ||
    '';

  const visibleProjectPapers = project
    ? sortPapers(
        project.papers.filter((p) => {
          const needle = paperFilterText.trim().toLowerCase();
          if (!needle) return true;
          return `${p.title} ${p.venue} ${p.abstract}`.toLowerCase().includes(needle);
        }),
        paperSort,
      )
    : [];

  const thesisBody = (wf?.thesis?.bodyMarkdown || project?.review?.text || '').trim();
  const parsedThesis = thesisBody ? parseReviewSections(thesisBody) : null;
  const liveVerify = thesisBody && project ? verifyReview(thesisBody, selected.length ? selected : refs) : null;
  const qualityReport = project ? getCurrentQualityReview(project) : null;
  const handoffPreview = project ? buildAiHandoffJson(project) : null;
  const slideTemplate = getSlideTemplate(wf?.slideTemplate);

  const sourceLabel = (source: WorkflowSearchSourceId) => {
    if (source === 'openalex') return 'OpenAlex';
    if (source === 'crossref') return 'Crossref';
    if (source === 'semanticscholar') return t('sourceS2');
    return t('wfSourceImported');
  };

  const badgeSourceLabel = (source: Paper['sources'][number]) => {
    if (source === 'openalex') return 'OpenAlex';
    if (source === 'crossref') return 'Crossref';
    if (source === 'semanticscholar') return t('paperBadgeS2');
    return t('paperBadgeImported');
  };

  function renderStageActionBar(stageId: WorkflowStageId, stageIndex: number) {
    if (!project) return null;
    const assignedEngine = stageId === 'export' ? undefined : aiRouting?.routes[stageId];
    const overridden = hasWorkflowStageOverride(project, stageId);
    const confirming = confirmRerun === stageId;
    const stageStatus = wf?.stageStatuses[stageId] ?? 'pending';
    const stageFinished = stageStatus === 'done' || stageStatus === 'skipped';
    const nextStageId = WORKFLOW_STAGES[stageIndex + 1];
    const nextUnrunSearch = stageFinished && nextStageId === 'search' && wf != null && searchNeedsReview(wf);
    return (
      <div className="stage-action-bar" data-testid={`stage-actions-${stageIndex}`}>
        <div className="stage-action-meta">
          {assignedEngine && (
            <span className="badge" data-testid={`stage-assigned-ai-${stageId}`}>
              {t('wfAssignedAi', { engine: WORKFLOW_AI_ENGINES[assignedEngine] })}
            </span>
          )}
          {overridden ? (
            <span className="badge override" data-testid={`stage-override-badge-${stageIndex}`}>
              {t('pipelineOverrideBadge')}
            </span>
          ) : null}
        </div>
        <div className="stage-action-btns">
          <Button
            disabled={anyBusy}
            onClick={() => setActivePanel(stageId)}
            data-testid={`stage-edit-btn-${stageIndex}`}
          >
            {t('pipelineStageBtnEdit')}
          </Button>
          <Button
            disabled={anyBusy}
            onClick={() => skipStage(stageId)}
            data-testid={`stage-skip-btn-${stageIndex}`}
          >
            {t('pipelineStageBtnSkip')}
          </Button>
          <Button
            disabled={anyBusy}
            onClick={() => requestRerun(stageId)}
            data-testid={`stage-rerun-btn-${stageIndex}`}
          >
            {t('pipelineStageBtnRerun')}
          </Button>
          {stageIndex < WORKFLOW_STAGES.length - 1 ? (
            <Button
              variant="primary"
              disabled={anyBusy}
              onClick={() => (stageFinished ? approveAndContinue(stageId) : onPrimaryRun())}
              data-testid={`stage-approve-btn-${stageIndex}`}
              data-action={stageFinished ? 'approve' : 'run'}
            >
              {stageFinished
                ? nextUnrunSearch
                  ? t('pipelineBtnContinueNext')
                  : t('pipelineStageBtnApproveContinue')
                : t('wfRunThisStage')}
            </Button>
          ) : null}
        </div>
        {confirming ? (
          <div className="callout warn stage-override-confirm" role="alert" data-testid={`stage-confirm-rerun-${stageIndex}`}>
            <p>{t('pipelineOverrideProtectHint')}</p>
            <div className="actions">
              <Button variant="primary" onClick={() => executeRerun(stageId, false)}>
                {t('pipelineBtnKeepEditsRerun')}
              </Button>
              <Button variant="danger" onClick={() => executeRerun(stageId, true)}>
                {t('pipelineBtnConfirmOverwrite')}
              </Button>
              <Button onClick={() => setConfirmRerun(null)}>{t('libraryBtnCancel')}</Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <section className="panel pipeline-home" aria-labelledby="pipeline-title" data-testid="pipeline-panel">
        <div className="keyword-head">
          <div>
            <h2 id="pipeline-title">{t('pipelineTitle')}</h2>
            <p className="help">{t('pipelineSubtitle')}</p>
          </div>
          <span className="badge active-ai-pill" data-testid="pipeline-active-backend">
            {t('pipelineActiveModelLabel')}：{backendLabel}
          </span>
        </div>

        {projects.length > 0 && (
          <label className="field">
            {t('pipelineHistoryLabel')}
            <select
              value={project?.id ?? ''}
              disabled={anyBusy}
              onChange={(event) => {
                workspace.select(event.target.value || null);
                setSteeringInput(null);
                setActivePanel(null);
                setConfirmRerun(null);
                setInputError('');
              }}
            >
              <option value="">{t('pipelineNewProjectOption')}</option>
              {projects.map((item) => {
                const itemWf = ensureWorkflow(item);
                const curMeta = STAGE_META[Math.min(itemWf.currentStage, STAGE_META.length - 1)];
                return (
                  <option key={item.id} value={item.id}>
                    {item.topic} · {item.status === 'done' ? t('pipelineDoneStatus') : curMeta ? t(curMeta.titleKey) : ''}
                  </option>
                );
              })}
            </select>
          </label>
        )}

        {!project && (
          <form onSubmit={startProject}>
            <label className="field">
              {t('pipelineTopicLabel')}
              <textarea
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                required
                maxLength={1000}
                rows={2}
                placeholder={t('pipelineTopicPlaceholder')}
                data-testid="pipeline-topic-input"
              />
            </label>
            <div className="examples" role="group" aria-label={t('examplesLabel')}>
              {TOPIC_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  className={topic === example ? 'chip active' : 'chip'}
                  onClick={() => setTopic(example)}
                >
                  {example}
                </button>
              ))}
            </div>
            <label className="field">
              {t('wfUploadMaterialsLabel')}
              <input
                type="file"
                multiple
                accept=".csv,.xlsx,.docx,.md,.txt,image/png,image/jpeg,image/webp,image/gif"
                disabled={fileLoading}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  if (files.length) void readFilesToMaterials(files, 'initial');
                }}
              />
            </label>
            {initialMaterials.length > 0 && (
              <div className="chips">
                {initialMaterials.map((item) => (
                  <span key={item.id} className="badge">
                    {item.name}
                  </span>
                ))}
              </div>
            )}
            <div className="pipeline-options">
              <label className="field">
                {t('pipelineModeLabel')}
                <select value={mode} onChange={(event) => setMode(event.target.value as Project['mode'])}>
                  <option value="step">{t('pipelineModeStep')}</option>
                  <option value="auto">{t('pipelineModeAuto')}</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={includeImports}
                  onChange={(event) => setIncludeImports(event.target.checked)}
                />
                {t('pipelineIncludeImports', { count: libraryImports.length })}
              </label>
              <label className="check">
                <input type="checkbox" checked={useS2} onChange={(event) => setUseS2(event.target.checked)} />
                {t('pipelineUseS2')}
              </label>
            </div>
            <div className="actions">
              <Button
                variant="primary"
                type="submit"
                disabled={loading || anyBusy || Boolean(storageError)}
                data-testid="pipeline-start-btn"
              >
                {t('wfStartBtn')}
              </Button>
              <Button
                type="submit"
                value="prepare"
                disabled={loading || anyBusy || Boolean(storageError)}
                data-testid="pipeline-prepare-btn"
              >
                {t('pipelineBtnPrepare')}
              </Button>
              <Button onClick={onImport}>{t('pipelineBtnImportExisting')}</Button>
            </div>
            <p className="human-help-inline">{t('pipelineHumanHelp')}</p>
          </form>
        )}

        {loading && <p className="help" role="status">{t('pipelineLoadingLocal')}</p>}
        {storageError && <p className="callout bad" role="alert">{storageError}</p>}
        {inputError && <p className="callout bad" role="alert">{inputError}</p>}
        {workspace.workError && <p className="callout bad" role="alert">{workspace.workError}</p>}
      </section>

      {project && wf && (
        <section
          ref={stageAnchorRef}
          className="panel pipeline-details"
          aria-labelledby="project-title"
          data-testid="pipeline-project"
        >
          <div className="project-header-row">
            <div>
              <h2 id="project-title">{project.topic}</h2>
              <p className="human-help-bar" data-testid="pipeline-human-help">
                {t('pipelineHumanHelp')}
              </p>
            </div>
            <div className="pipeline-options">
              <label className="field">
                {t('pipelineModeLabel')}
                <select
                  value={project.mode}
                  disabled={anyBusy}
                  onChange={(event) => {
                    const nextMode = event.target.value as Project['mode'];
                    edit((current) => ({ ...current, mode: nextMode }));
                  }}
                >
                  <option value="step">{t('pipelineModeStep')}</option>
                  <option value="auto">{t('pipelineModeAuto')}</option>
                </select>
              </label>
            </div>
          </div>

          <div className="stage-progress-head">
            <span className="status-line meta-num">
              {t('pipelineProgressLabel', { done: completedCount, total: WORKFLOW_STAGES.length })}
            </span>
            <div
              className="stage-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={WORKFLOW_STAGES.length}
              aria-valuenow={completedCount}
              aria-label={t('pipelineStagesAria')}
            >
              <div
                className="stage-progress-fill"
                style={{ width: `${Math.round((completedCount / WORKFLOW_STAGES.length) * 100)}%` }}
              />
            </div>
          </div>

          <ol className="pipeline-stages workflow-stages-6" aria-label={t('pipelineStagesAria')} data-testid="workflow-stepper">
            {STAGE_META.map((meta, index) => {
              const st = wf.stageStatuses[meta.id] ?? 'pending';
              const statusLabel =
                st === 'done'
                  ? t('pipelineStatusDone')
                  : st === 'skipped'
                    ? t('pipelineStatusSkipped')
                    : st === 'running'
                      ? t('pipelineStatusRunning')
                      : st === 'failed'
                        ? t('pipelineStatusFailed')
                        : st === 'cancelled'
                          ? t('pipelineStatusCancelled')
                          : st === 'ready'
                            ? t('pipelineStatusReady')
                            : t('pipelineStatusPending');
              const overridden = hasWorkflowStageOverride(project, meta.id);
              return (
                <li
                  key={meta.id}
                  data-status={st}
                  data-stage={meta.id}
                  data-overridden={overridden ? 'true' : undefined}
                  data-testid={`workflow-step-${meta.id}`}
                  className={openPanel === meta.id ? 'is-focused' : undefined}
                  onClick={() => setActivePanel(meta.id)}
                >
                  <div className="stage-step-top">
                    <span className="stage-step-num" aria-hidden="true">
                      {index + 1}
                    </span>
                    {overridden ? <span className="stage-override-dot" title={t('pipelineOverrideBadge')} /> : null}
                  </div>
                  <strong>{t(meta.titleKey)}</strong>
                  <span className="stage-step-desc">{t(meta.descKey)}</span>
                  <span className="stage-step-state">{statusLabel}</span>
                </li>
              );
            })}
          </ol>

          {/* Mid-run steering box */}
          <div className="steering-box" data-testid="pipeline-steering-box">
            <div className="keyword-head">
              <label htmlFor="pipeline-steering-input">{t('pipelineSteeringLabel')}</label>
              {activeSteering.trim() ? (
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => {
                    setSteeringInput('');
                    steeringRef.current = '';
                    if (!busy) edit((current) => ({ ...current, steering: '' }));
                  }}
                >
                  {t('pipelineSteeringClear')}
                </button>
              ) : null}
            </div>
            <input
              id="pipeline-steering-input"
              value={activeSteering}
              placeholder={t('pipelineSteeringPlaceholder')}
              data-testid="pipeline-steering-input"
              onChange={(event) => {
                const val = event.target.value;
                setSteeringInput(val);
                steeringRef.current = val;
              }}
              onBlur={() => {
                if (!busy && activeSteering !== (project.steering ?? '')) {
                  edit((current) => ({ ...current, steering: activeSteering }));
                }
              }}
            />
            <div className="chips steering-chips">
              {STEERING_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={activeSteering.includes(preset) ? 'chip active' : 'chip'}
                  onClick={() => {
                    const nextVal = activeSteering.trim() ? `${activeSteering.trim()}；${preset}` : preset;
                    setSteeringInput(nextVal);
                    steeringRef.current = nextVal;
                    if (!busy) edit((current) => ({ ...current, steering: nextVal }));
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <p className="help">{t('pipelineSteeringHint')}</p>
          </div>

          {anyBusy || activeStatusMessage ? (
            <div className="live-status-banner" role="status" aria-live="polite" data-testid="pipeline-live-status">
              <span className="live-pulse" aria-hidden="true" />
              <span>
                <strong>{t('pipelineStatusBannerPrefix')}：</strong>
                {activeStatusMessage || project.progress}
              </span>
            </div>
          ) : project.progress ? (
            <p className="status-line" role="status">{project.progress}</p>
          ) : null}

          {project.error && <p className="callout bad" role="alert">{project.error}</p>}
          {itemError && <p className="callout bad pre-lines" role="alert">{itemError}</p>}

          {showSearchFallback && (
            <p className="callout warn" role="status" data-testid="search-query-fallback">
              {config.apiKey.trim()
                ? t('wfSearchQueryEmptyAi', { query: queryPreview })
                : t('wfSearchQueryEmpty', { query: queryPreview })}
            </p>
          )}

          <div className="actions">
            {busy ? (
              <>
                <Button
                  disabled={pauseQueued}
                  onClick={() => {
                    pauseRequestedRef.current = true;
                    setPauseQueued(true);
                  }}
                  data-testid="pipeline-pause-after-btn"
                >
                  {pauseQueued ? t('pipelinePauseQueued') : t('pipelineBtnPauseAfter')}
                </Button>
                <Button variant="danger" onClick={workspace.cancel} data-testid="pipeline-cancel-btn">
                  {t('pipelineBtnCancel')}
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                disabled={Boolean(storageError) || anyBusy || !primaryAction}
                onClick={onPrimaryRun}
                data-testid="pipeline-primary-run-btn"
                data-action={primaryAction?.kind ?? 'run'}
              >
                {primaryAction
                  ? `${primaryAction.kind === 'continue' ? t('pipelineBtnContinueNext') : t('wfRunThisStage')} · ${t(STAGE_META[WORKFLOW_STAGES.indexOf(primaryAction.stageId)]!.titleKey)}`
                  : t('wfRunThisStage')}
              </Button>
            )}
            {showSearchFallback && (
              <Button disabled={anyBusy} onClick={fillPlannedQueries} data-testid="search-fill-query-btn">
                {t('wfSearchFillQuery')}
              </Button>
            )}
            <Button disabled={anyBusy} onClick={onImport}>
              {t('pipelineBtnImport')}
            </Button>
          </div>

          {/* STAGE 1: Ingest & AI校正 */}
          {openPanel === 'ingest' && (
            <div className="stage-output workflow-active-stage" data-testid="stage-panel-0">
              <h3>1 · {t('wfStageIngest')}</h3>
              {renderStageActionBar('ingest', 0)}
              <p className="help">{t('resultsViewHelp')}</p>
              <label className="field">
                {t('wfUploadMaterialsLabel')}
                <input
                  type="file"
                  multiple
                  accept=".csv,.xlsx,.docx,.md,.txt,image/png,image/jpeg,image/webp,image/gif"
                  disabled={anyBusy}
                  data-testid="workflow-material-upload"
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    if (files.length) void readFilesToMaterials(files, 'project');
                  }}
                />
              </label>
              <div className="actions">
                <Button
                  disabled={anyBusy}
                  onClick={() =>
                    edit((current) => ({
                      ...current,
                      materials: [
                        ...current.materials,
                        { id: crypto.randomUUID(), name: t('resultsViewNoteDefaultName'), text: '' },
                      ],
                    }))
                  }
                  data-testid="workflow-add-note-btn"
                >
                  {t('resultsViewBtnAddNote')}
                </Button>
                {project.materials.length > 0 && (
                  <Button disabled={anyBusy} onClick={() => void runEvidenceMatching()}>
                    {itemBusy === 'match-evidence' ? t('pipelineDeepening') : t('wfIngestMatchEvidenceBtn')}
                  </Button>
                )}
              </div>

              {project.materials.map((item) => (
                <article key={item.id} className="stage-record">
                  <div className="keyword-head">
                    <strong>{item.name}</strong>
                    <Button
                      disabled={anyBusy}
                      onClick={() =>
                        edit((current) => ({
                          ...current,
                          materials: current.materials.filter((m) => m.id !== item.id),
                        }))
                      }
                    >
                      {t('resultsViewBtnRemove')}
                    </Button>
                  </div>
                  {item.warning && <p className="callout warn">{item.warning}</p>}
                  {item.image && <img className="figure-preview" src={item.image} alt={item.text || item.name} />}
                  <label className="field">
                    {item.image ? t('resultsViewCaptionOptional') : t('resultsViewMaterialText')}
                    <textarea
                      rows={item.image ? 2 : 3}
                      value={item.text}
                      disabled={anyBusy}
                      onChange={(event) => {
                        const text = event.target.value;
                        edit((current) => ({
                          ...current,
                          materials: current.materials.map((m) => (m.id === item.id ? { ...m, text } : m)),
                        }));
                      }}
                    />
                  </label>
                </article>
              ))}

              {wf.ingest && (
                <div className="stage-record" data-testid="ingest-normalized-card">
                  <h4>{t('wfIngestNormalizedTitle')}</h4>
                  <label className="field">
                    {t('wfIngestTopicLabel')}
                    <input
                      value={wf.ingest.cleanedTopic}
                      disabled={anyBusy}
                      onChange={(event) => {
                        const cleanedTopic = event.target.value;
                        patchWorkflow((curWf) => ({
                          stageOverrides: { ...curWf.stageOverrides, ingest: true },
                          ingest: curWf.ingest ? { ...curWf.ingest, cleanedTopic, userEdited: true } : null,
                        }));
                      }}
                    />
                  </label>
                  <label className="field">
                    {t('wfIngestObjectiveLabel')}
                    <textarea
                      rows={2}
                      value={wf.ingest.objective}
                      disabled={anyBusy}
                      onChange={(event) => {
                        const objective = event.target.value;
                        patchWorkflow((curWf) => ({
                          stageOverrides: { ...curWf.stageOverrides, ingest: true },
                          ingest: curWf.ingest ? { ...curWf.ingest, objective, userEdited: true } : null,
                        }));
                      }}
                    />
                  </label>
                  <label className="field">
                    {t('wfIngestFindingsLabel')}
                    <textarea
                      rows={3}
                      value={wf.ingest.candidateFindings.join('\n')}
                      disabled={anyBusy}
                      onChange={(event) => {
                        const candidateFindings = event.target.value.split('\n').filter((l) => l.trim());
                        patchWorkflow((curWf) => ({
                          stageOverrides: { ...curWf.stageOverrides, ingest: true },
                          ingest: curWf.ingest ? { ...curWf.ingest, candidateFindings, userEdited: true } : null,
                        }));
                      }}
                    />
                  </label>
                  {wf.ingest.dataGaps.length > 0 && (
                    <div className="callout warn">
                      <strong>{t('wfIngestGapsLabel')}</strong>
                      <ul>
                        {wf.ingest.dataGaps.map((gap, i) => (
                          <li key={i}>{gap}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STAGE 2: Search (source priority + [AI推荐] + Scholar/CNKI official deep links + results) */}
          {openPanel === 'search' && (
            <div className="stage-output workflow-active-stage" data-testid="stage-panel-1">
              <h3>2 · {t('wfStageSearch')}</h3>
              {renderStageActionBar('search', 1)}

              {/* [AI推荐] Card */}
              {wf.searchPlan.recommendation && (
                <div className="ai-rec-card" data-testid="search-ai-recommendation">
                  <div className="keyword-head">
                    <div className="keyword-title-row">
                      <span className="badge ai-rec-badge">{t('wfSearchAiRecTag')}</span>
                      <strong>{t('wfSearchAiRecTitle')}</strong>
                      {wf.searchPlan.recommendation.accepted ? (
                        <span className="badge oa">{t('wfSearchAiRecAccepted')}</span>
                      ) : null}
                    </div>
                    <div className="actions">
                      <Button
                        variant="primary"
                        disabled={anyBusy}
                        data-testid="accept-ai-recommendation-btn"
                        onClick={() => {
                          const rec = wf.searchPlan.recommendation;
                          if (!rec) return;
                          patchWorkflow(
                            (curWf) => ({
                              searchPlan: {
                                ...curWf.searchPlan,
                                sources: applySearchRecommendation(curWf.searchPlan.sources, rec),
                                recommendation: { ...rec, accepted: true },
                              },
                            }),
                            (current) => ({
                              queries:
                                !current.overrides?.queries && rec.suggestedQueries.length
                                  ? rec.suggestedQueries
                                  : current.queries,
                            }),
                          );
                        }}
                      >
                        {t('wfSearchAiRecAccept')}
                      </Button>
                      <Button disabled={anyBusy} onClick={() => void refreshAiSearchRec()}>
                        {itemBusy === 'ai-rec' ? t('summaryLoading') : t('wfSearchAiRecRefresh')}
                      </Button>
                    </div>
                  </div>
                  <p className="help">{wf.searchPlan.recommendation.rationale}</p>
                  <p className="help">
                    推荐优先级：{wf.searchPlan.recommendation.sources.map((id) => sourceLabel(id)).join(' → ')}
                  </p>
                  <p className="help external-note">{wf.searchPlan.recommendation.deepLinkNote}</p>
                </div>
              )}

              {/* User Source Selection & Priority Order */}
              <div className="stage-record" data-testid="search-source-priority">
                <h4>{t('wfSearchSourceOrderTitle')}</h4>
                <div className="source-priority-list">
                  {wf.searchPlan.sources.map((src, idx) => (
                    <div className="source-priority-row" key={src.id} data-testid={`source-row-${src.id}`}>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={src.enabled}
                          disabled={anyBusy}
                          onChange={(event) => {
                            const enabled = event.target.checked;
                            patchWorkflow((curWf) => ({
                              stageOverrides: { ...curWf.stageOverrides, search: true },
                              searchPlan: {
                                ...curWf.searchPlan,
                                sources: curWf.searchPlan.sources.map((item) =>
                                  item.id === src.id ? { ...item, enabled } : item,
                                ),
                              },
                            }));
                          }}
                        />
                        <span className="meta-num">#{idx + 1}</span>
                        <strong>{sourceLabel(src.id)}</strong>
                        {src.id === 'imported' ? (
                          <span className="badge source-imported">{project.imports.length} 篇</span>
                        ) : null}
                      </label>
                      <div className="reorder-actions">
                        <Button
                          disabled={anyBusy || idx === 0}
                          data-testid={`source-up-${src.id}`}
                          onClick={() =>
                            patchWorkflow((curWf) => ({
                              stageOverrides: { ...curWf.stageOverrides, search: true },
                              searchPlan: {
                                ...curWf.searchPlan,
                                sources: reorderSearchSources(curWf.searchPlan.sources, src.id, 'up'),
                              },
                            }))
                          }
                        >
                          {t('pipelineBtnMoveUp')}
                        </Button>
                        <Button
                          disabled={anyBusy || idx === wf.searchPlan.sources.length - 1}
                          data-testid={`source-down-${src.id}`}
                          onClick={() =>
                            patchWorkflow((curWf) => ({
                              stageOverrides: { ...curWf.stageOverrides, search: true },
                              searchPlan: {
                                ...curWf.searchPlan,
                                sources: reorderSearchSources(curWf.searchPlan.sources, src.id, 'down'),
                              },
                            }))
                          }
                        >
                          {t('pipelineBtnMoveDown')}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Editable Queries + Scholar/CNKI official deep links */}
              <label className="field">
                {t('pipelineQueriesLabel')}
                <textarea
                  rows={3}
                  value={savedQueryLines.length ? project.queries.join('\n') : ''}
                  placeholder={t('wfSearchQueryPlaceholder')}
                  disabled={anyBusy}
                  data-testid="pipeline-queries-textarea"
                  onChange={(event) => {
                    const queries = event.target.value.split('\n');
                    edit((current) => {
                      const curWf = ensureWorkflow(current);
                      return {
                        ...current,
                        queries,
                        overrides: { ...getOverrides(current), queries: true },
                        workflow: {
                          ...curWf,
                          stageOverrides: { ...curWf.stageOverrides, search: true },
                        },
                      };
                    });
                  }}
                />
              </label>
              <p className="help" data-testid="search-query-hint">{t('wfSearchQueryHint')}</p>

              <div className="stage-record">
                <h4>{t('wfDeepLinksTitle')}</h4>
                <div className="actions">
                  <a
                    className="btn ghost"
                    href={googleScholarSearchUrl(externalQuery)}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="workflow-open-scholar"
                  >
                    {t('btnOpenGoogleScholar')}
                  </a>
                  <a
                    className="btn ghost"
                    href={cnkiSearchUrl(externalQuery)}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="workflow-open-cnki"
                  >
                    {t('btnOpenCnki')}
                  </a>
                  <Button onClick={onImport}>{t('pipelineBtnImport')}</Button>
                </div>
                <p className="help external-note">{t('externalSearchNote')}</p>
              </div>

              {/* Retrieved & Screened Papers */}
              {project.papers.length > 0 && (
                <div className="stage-record" data-testid="workflow-paper-list">
                  <div className="keyword-head">
                    <h4>{t('pipelineSectionPapers', { count: project.papers.length })}（已纳入 {selected.length}/{SELECT_LIMIT} 篇）</h4>
                  </div>
                  <div className="post-filter-bar compact">
                    <input
                      value={paperFilterText}
                      placeholder={t('postFilterTextPlaceholder')}
                      onChange={(event) => setPaperFilterText(event.target.value)}
                    />
                    <select
                      value={paperSort}
                      data-testid="workflow-paper-sort"
                      onChange={(event) => setPaperSort(event.target.value as SortKey)}
                    >
                      <option value="relevance">{t('sortRelevance')}</option>
                      <option value="year">{t('sortYear')}</option>
                      <option value="year_asc">{t('sortYearAsc')}</option>
                      <option value="citations">{t('sortCitations')}</option>
                    </select>
                    {addableLibraryPapers.length > 0 && (
                      <select
                        defaultValue=""
                        disabled={anyBusy}
                        aria-label={t('pipelineBtnAddFromLibrary')}
                        onChange={(event) => {
                          const picked = addableLibraryPapers.find((p) => p.id === event.target.value);
                          event.target.value = '';
                          if (picked) edit((current) => addPaperToProject(current, picked));
                        }}
                      >
                        <option value="">+ {t('pipelineBtnAddFromLibrary')} ({addableLibraryPapers.length})</option>
                        {addableLibraryPapers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title.slice(0, 60)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="stage-records">
                    {visibleProjectPapers.map((paper, idx) => {
                      const row = project.screening.find((r) => r.paperId === paper.id);
                      const isSelected = row ? row.selected : !project.excluded.includes(paper.id);
                      const landing = paperLandingUrl(paper);
                      const pdfLink = safeHttpUrl(paper.pdfUrl ?? null);
                      const oaLink = safeHttpUrl(paper.oaUrl);
                      const deepNote = project.deepNotes?.[paper.id];
                      return (
                        <article className="stage-paper-row" key={paper.id}>
                          <div className="keyword-head">
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                disabled={anyBusy}
                                onChange={(event) => {
                                  const checked = event.target.checked;
                                  edit((current) => {
                                    const curWf = ensureWorkflow(current);
                                    const hasRow = current.screening.some((r) => r.paperId === paper.id);
                                    const nextScreening = hasRow
                                      ? current.screening.map((r) =>
                                          r.paperId === paper.id ? { ...r, selected: checked, userOverride: true } : r,
                                        )
                                      : [
                                          ...current.screening,
                                          { paperId: paper.id, score: 80, reason: '手动选择', selected: checked, userOverride: true },
                                        ];
                                    return {
                                      ...current,
                                      screening: nextScreening,
                                      overrides: { ...getOverrides(current), screening: true },
                                      workflow: { ...curWf, stageOverrides: { ...curWf.stageOverrides, search: true } },
                                    };
                                  });
                                }}
                              />
                              <span>
                                <strong>{paper.title}</strong>
                                <small className="meta-num">
                                  {paper.year ?? t('paperUnknownYear')} · {paper.venue || t('paperUnknownVenue')} ·{' '}
                                  {paper.citations == null
                                    ? t('paperUnknownCitations')
                                    : t('paperCitations', { count: paper.citations })}
                                  {row ? ` · ${row.score}/100` : ''}
                                </small>
                              </span>
                            </label>
                            {row && (
                              <div className="reorder-actions">
                                <Button
                                  disabled={anyBusy || idx === 0}
                                  onClick={() =>
                                    edit((current) => ({
                                      ...current,
                                      overrides: { ...getOverrides(current), screening: true },
                                      screening: reorderScreening(current.screening, paper.id, 'up'),
                                    }))
                                  }
                                >
                                  {t('pipelineBtnMoveUp')}
                                </Button>
                                <Button
                                  disabled={anyBusy || idx === visibleProjectPapers.length - 1}
                                  onClick={() =>
                                    edit((current) => ({
                                      ...current,
                                      overrides: { ...getOverrides(current), screening: true },
                                      screening: reorderScreening(current.screening, paper.id, 'down'),
                                    }))
                                  }
                                >
                                  {t('pipelineBtnMoveDown')}
                                </Button>
                              </div>
                            )}
                          </div>
                          <div className="badges">
                            {paper.sources.map((s) => (
                              <span className={`badge source-${s}`} key={s}>
                                {badgeSourceLabel(s)}
                              </span>
                            ))}
                            {paper.isOpenAccess ? <span className="badge oa">{t('paperBadgeOa')}</span> : null}
                            {row?.userOverride ? <span className="badge override">{t('pipelineOverrideBadge')}</span> : null}
                          </div>
                          <div className="link-row">
                            {paper.doi && (
                              <a className="link-pill" href={doiUrl(paper.doi)} target="_blank" rel="noreferrer">
                                DOI {paper.doi}
                              </a>
                            )}
                            {landing && (
                              <a className="link-pill" href={landing} target="_blank" rel="noreferrer">
                                {t('paperLandingLink')}
                              </a>
                            )}
                            {pdfLink && (
                              <a className="link-pill is-oa" href={pdfLink} target="_blank" rel="noreferrer">
                                {t('paperOaPdfLink')}
                              </a>
                            )}
                            {pdfLink && onPreviewPdf && (
                              <button
                                type="button"
                                className="text-link-btn"
                                onClick={() => onPreviewPdf(paper, pdfLink)}
                              >
                                {t('paperBtnPreviewPdf')}
                              </button>
                            )}
                            {oaLink && oaLink !== pdfLink && (
                              <a className="link-pill is-oa" href={oaLink} target="_blank" rel="noreferrer">
                                {t('paperOaPageLink')}
                              </a>
                            )}
                            <button
                              type="button"
                              className="text-link-btn"
                              disabled={anyBusy}
                              onClick={() => void runDeepenOnePaper(paper)}
                            >
                              {itemBusy === `deep:${paper.id}` ? t('pipelineDeepening') : t('pipelineBtnDeepenPaper')}
                            </button>
                            <button
                              type="button"
                              className="text-link-btn"
                              onClick={() => onSave(paper, project.summaries[paper.id])}
                            >
                              {t('pipelineBtnSaveToList')}
                            </button>
                          </div>
                          {deepNote && (
                            <div className="deep-note-card">
                              <strong>{t('pipelineDeepNoteTitle')}</strong> · <small>{deepNote.caveat}</small>
                              <p><strong>{t('summaryFindings')}：</strong>{deepNote.findings}</p>
                              <p><strong>{t('summaryLimitations')}：</strong>{deepNote.limitations}</p>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="stage-record" data-testid="deep-read-panel">
                <h4>{t('wfDeepReadTitle')}</h4>
                <p className="help">{t('wfDeepReadHelp')}</p>
                <p className="help" data-testid="deep-read-estimate">
                  {t('wfDeepReadEstimate', {
                    pages: deepReadEstimate.pages,
                    images: deepReadEstimate.images,
                    chunks: deepReadEstimate.chunks,
                    tokens: deepReadEstimate.inputTokens,
                    capped: deepReadEstimate.capped ? t('wfDeepReadEstimateCapped') : t('wfDeepReadEstimateKnown'),
                  })}
                </p>
                {selected.length === 0 ? (
                  <p className="help">{t('wfDeepReadNeedSelection')}</p>
                ) : (
                  <>
                    <div className="actions">
                      <Button disabled={anyBusy} onClick={() => setDeepPick(selected.map((paper) => paper.id))}>
                        {t('wfDeepReadSelectAll')}
                      </Button>
                      <Button disabled={anyBusy} onClick={() => setDeepPick([])}>
                        {t('wfDeepReadClear')}
                      </Button>
                      <Button
                        variant="primary"
                        data-testid="deep-read-run"
                        disabled={anyBusy || deepPick.length === 0}
                        onClick={() => void runDeepReads()}
                      >
                        {itemBusy === 'deep-read' ? t('wfDeepReadRunningShort') : t('wfDeepReadRun', { count: deepPick.length })}
                      </Button>
                    </div>
                    {selected.map((paper) => {
                      const read = project.deepReads?.[paper.id];
                      const stored = project.fullTexts?.[paper.id];
                      const pdfLink = safeHttpUrl(read?.oaPdfUrl ?? stored?.oaPdfUrl ?? paper.pdfUrl ?? null);
                      const landing = safeHttpUrl(read?.landingUrl ?? stored?.landingUrl ?? paper.oaUrl ?? paper.recordUrl ?? null);
                      return (
                        <article key={paper.id} className="stage-record" data-testid="deep-read-paper">
                          <label className="check">
                            <input
                              type="checkbox"
                              data-testid="deep-read-toggle"
                              checked={deepPick.includes(paper.id)}
                              disabled={anyBusy}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                setDeepPick((prev) => (checked ? [...prev, paper.id] : prev.filter((id) => id !== paper.id)));
                              }}
                            />
                            <span>
                              <strong>{paper.title}</strong>
                              <small className="meta-num">
                                {read ? basisLabel(read) : stored ? t('wfDeepReadExtracted', { name: stored.sourceLabel }) : t('wfDeepReadNotRun')}
                                {read?.missingFullText ? ` · ${t('wfDeepReadMissing')}` : ''}
                              </small>
                            </span>
                          </label>
                          <div className="actions">
                            <label className="field">
                              {t('wfDeepReadUploadPdf')}
                              <input
                                type="file"
                                accept="application/pdf,.pdf"
                                data-testid="deep-read-upload"
                                disabled={anyBusy}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  if (file) void uploadDeepPdf(paper.id, file);
                                }}
                              />
                            </label>
                            <label className="field">
                              {t('wfDeepReadUploadFigure')}
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                data-testid="deep-read-figure"
                                disabled={anyBusy}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  if (file) uploadDeepFigure(paper.id, file);
                                }}
                              />
                            </label>
                            {pdfLink ? (
                              <a className="btn ghost" href={pdfLink} target="_blank" rel="noreferrer">
                                {t('wfDeepReadOpenPdf')}
                              </a>
                            ) : null}
                            {landing && landing !== pdfLink ? (
                              <a className="btn ghost" href={landing} target="_blank" rel="noreferrer">
                                {t('wfDeepReadOpenLanding')}
                              </a>
                            ) : null}
                          </div>
                          {(project.figureUploads?.[paper.id]?.length ?? 0) > 0 ? (
                            <p className="help">{t('wfDeepReadFiguresReady', { count: project.figureUploads?.[paper.id]?.length ?? 0 })}</p>
                          ) : null}
                          {read ? (
                            <div data-testid="deep-read-card">
                              <p className="callout warn">{read.caveat}</p>
                              <label className="field">
                                {t('wfDeepReadMethods')}
                                <textarea
                                  rows={2}
                                  value={read.methods}
                                  disabled={anyBusy}
                                  onChange={(event) => patchDeepRead(paper.id, { methods: event.target.value })}
                                />
                              </label>
                              <label className="field">
                                {t('wfDeepReadRelation')}
                                <textarea
                                  rows={2}
                                  value={read.relationDetail}
                                  disabled={anyBusy}
                                  onChange={(event) => patchDeepRead(paper.id, { relationDetail: event.target.value })}
                                />
                              </label>
                              {read.keyResults.map((item, index) => (
                                <p key={`${item.location}-${index}`}>
                                  <span className="badge">{item.location}</span> {item.text}
                                </p>
                              ))}
                              {read.claims.map((claim, index) => (
                                <p key={`${claim.location}-${index}`}>
                                  <span className="badge">{claim.location}</span> {claim.text}
                                  {claim.unverified ? <small> {t('wfDeepReadUnverifiedImage')}</small> : null}
                                  {claim.evidence && claim.evidence !== claim.text ? <small> {claim.evidence}</small> : null}
                                </p>
                              ))}
                              <p className="help">{read.limitations}</p>
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          )}

          {/* STAGE 3: Typesetting / Citations / Corrections */}
          {openPanel === 'typeset' && (
            <div className="stage-output workflow-active-stage" data-testid="stage-panel-2">
              <div className="keyword-head">
                <h3>3 · {t('wfStageTypeset')}</h3>
                <div className="nav-view compact-toggle" role="group" aria-label={t('pipelineReviewMarkdown')}>
                  <button
                    type="button"
                    aria-current={reviewMode === 'outline' ? 'page' : undefined}
                    onClick={() => setReviewMode('outline')}
                  >
                    {t('pipelineReviewModeOutline')}
                  </button>
                  <button
                    type="button"
                    aria-current={reviewMode === 'markdown' ? 'page' : undefined}
                    onClick={() => setReviewMode('markdown')}
                  >
                    {t('pipelineReviewModeMarkdown')}
                  </button>
                </div>
              </div>
              {renderStageActionBar('typeset', 2)}

              <div className="stage-grid">
                <label className="field">
                  {t('wfTypesetTitleLabel')}
                  <input
                    value={wf.thesis?.title ?? project.topic}
                    disabled={anyBusy}
                    onChange={(event) => {
                      const title = event.target.value;
                      patchWorkflow((curWf) => ({
                        stageOverrides: { ...curWf.stageOverrides, typeset: true },
                        thesis: {
                          ...(curWf.thesis ?? {
                            title: project.topic,
                            abstractZh: '',
                            keywordsZh: [],
                            bodyMarkdown: thesisBody,
                            corrections: [],
                            updatedAt: new Date().toISOString(),
                          }),
                          title,
                          userEdited: true,
                        },
                      }));
                    }}
                  />
                </label>
                <label className="field">
                  {t('wfTypesetKeywordsLabel')}
                  <input
                    value={(wf.thesis?.keywordsZh ?? []).join('；')}
                    disabled={anyBusy}
                    onChange={(event) => {
                      const keywordsZh = event.target.value.split(/[,，;；]/).map((s) => s.trim()).filter(Boolean);
                      patchWorkflow((curWf) => ({
                        stageOverrides: { ...curWf.stageOverrides, typeset: true },
                        thesis: {
                          ...(curWf.thesis ?? {
                            title: project.topic,
                            abstractZh: '',
                            keywordsZh: [],
                            bodyMarkdown: thesisBody,
                            corrections: [],
                            updatedAt: new Date().toISOString(),
                          }),
                          keywordsZh,
                          userEdited: true,
                        },
                      }));
                    }}
                  />
                </label>
              </div>
              <label className="field">
                {t('wfTypesetAbstractLabel')}
                <textarea
                  rows={3}
                  value={wf.thesis?.abstractZh ?? ''}
                  disabled={anyBusy}
                  onChange={(event) => {
                    const abstractZh = event.target.value;
                    patchWorkflow((curWf) => ({
                      stageOverrides: { ...curWf.stageOverrides, typeset: true },
                      thesis: {
                        ...(curWf.thesis ?? {
                          title: project.topic,
                          abstractZh: '',
                          keywordsZh: [],
                          bodyMarkdown: thesisBody,
                          corrections: [],
                          updatedAt: new Date().toISOString(),
                        }),
                        abstractZh,
                        userEdited: true,
                      },
                    }));
                  }}
                />
              </label>

              {reviewMode === 'outline' && parsedThesis && parsedThesis.sections.length > 0 ? (
                <div className="review-sections-editor">
                  {parsedThesis.sections.map((section, idx) => {
                    const allHeadings = parsedThesis.sections.map((s) => s.heading);
                    const secNote = project.sectionNotes?.[section.heading];
                    return (
                      <article className="stage-record review-section-card" key={idx}>
                        <div className="keyword-head">
                          <input
                            className="section-heading-input"
                            value={section.heading}
                            disabled={anyBusy}
                            onChange={(event) => {
                              const nextMd = replaceReviewSection(thesisBody, idx, event.target.value, section.body);
                              edit((current) => editThesisMarkdown(current, nextMd));
                            }}
                          />
                          {parsedThesis.sections.length > 1 && (
                            <Button
                              disabled={anyBusy}
                              onClick={() => {
                                const remaining = parsedThesis.sections.filter((_, i) => i !== idx);
                                const nextMd = serializeReviewSections({ ...parsedThesis, sections: remaining });
                                edit((current) => editThesisMarkdown(current, nextMd));
                              }}
                            >
                              {t('pipelineSectionBtnDelete')}
                            </Button>
                          )}
                        </div>
                        <textarea
                          rows={5}
                          value={section.body}
                          disabled={anyBusy}
                          onChange={(event) => {
                            const nextMd = replaceReviewSection(thesisBody, idx, section.heading, event.target.value);
                            edit((current) => editThesisMarkdown(current, nextMd));
                          }}
                        />
                        <div className="section-restyle-row">
                          <input
                            value={sectionPrompts[idx] ?? ''}
                            disabled={anyBusy}
                            placeholder={t('pipelineSectionRestylePlaceholder')}
                            onChange={(event) =>
                              setSectionPrompts((prev) => ({ ...prev, [idx]: event.target.value }))
                            }
                          />
                          <Button
                            disabled={anyBusy}
                            onClick={() => void runRestyleSection(idx, section.heading, section.body, allHeadings)}
                          >
                            {itemBusy === `restyle:${idx}` ? t('pipelineSectionRestyling') : t('pipelineSectionBtnRestyle')}
                          </Button>
                          <Button
                            variant="primary"
                            disabled={anyBusy}
                            onClick={() => void runDeepenOneSection(section.heading, section.body)}
                          >
                            {itemBusy === `deep-sec:${section.heading}` ? t('pipelineDeepening') : t('pipelineBtnDeepenSection')}
                          </Button>
                        </div>
                        {secNote && (
                          <div className="deep-note-card">
                            <strong>{t('pipelineDeepSectionTitle')}</strong> · <small>{secNote.caveat}</small>
                            <p>{secNote.findings}</p>
                          </div>
                        )}
                      </article>
                    );
                  })}
                  <Button
                    disabled={anyBusy}
                    onClick={() => {
                      const nextSections = [
                        ...parsedThesis.sections,
                        { heading: `${parsedThesis.sections.length + 1} 新增章节`, body: '' },
                      ];
                      edit((current) =>
                        editThesisMarkdown(current, serializeReviewSections({ ...parsedThesis, sections: nextSections })),
                      );
                    }}
                  >
                    + {t('pipelineReviewAddSection')}
                  </Button>
                </div>
              ) : (
                <label className="field">
                  {t('pipelineReviewMarkdown')}
                  <textarea
                    className="draft-editor"
                    rows={12}
                    value={thesisBody}
                    disabled={anyBusy}
                    data-testid="review-markdown-textarea"
                    onChange={(event) => edit((current) => editThesisMarkdown(current, event.target.value))}
                  />
                </label>
              )}

              {wf.thesis?.corrections.length ? (
                <div className="callout">
                  <strong>{t('wfTypesetCorrectionsTitle')}</strong>
                  <ul>
                    {wf.thesis.corrections.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {liveVerify && (
                <>
                  {liveVerify.invalidNumbers.length > 0 && (
                    <p className="callout warn">
                      {t('pipelineInvalidNumbers', { nums: liveVerify.invalidNumbers.map((n) => `[${n}]`).join(' ') })}
                    </p>
                  )}
                  {liveVerify.unknownDois.length > 0 && (
                    <p className="callout warn">
                      {t('pipelineUnknownDois', { dois: liveVerify.unknownDois.join('、') })}
                    </p>
                  )}
                  {(liveVerify.unsupportedClaims?.length ?? 0) > 0 && (
                    <p className="callout warn" data-testid="review-unsupported-callout">
                      <span className="badge unsupported">{t('pipelineUnsupportedTag')}</span>{' '}
                      {t('pipelineUnsupportedParagraphs', { count: liveVerify.unsupportedClaims?.length ?? 0 })}
                    </p>
                  )}
                </>
              )}

              <details className="stage-record">
                <summary>{t('wfTypesetGbtPreview', { count: refs.length })}</summary>
                <pre className="refs-pre">{refs.length ? formatGbtList(refs) : '（尚未纳入文献）'}</pre>
              </details>
            </div>
          )}

          {/* STAGE 4: Figures, Structured Tables, PPT (.pptx) */}
          {openPanel === 'visuals' && (
            <div className="stage-output workflow-active-stage" data-testid="stage-panel-3">
              <div className="keyword-head">
                <h3>4 · {t('wfStageVisuals')}</h3>
                <Button
                  variant="primary"
                  disabled={anyBusy || Boolean(exportBusy)}
                  onClick={() => void handleExport('pptx')}
                  data-testid="download-pptx-btn"
                >
                  {exportBusy === 'pptx' ? t('wfVisualsExportingPptx') : t('wfVisualsDownloadPptx')}
                </Button>
              </div>
              {renderStageActionBar('visuals', 3)}
              {exportNotice && <p className="callout" role="status">{exportNotice}</p>}

              <div className="stage-record" data-testid="defense-ppt-template">
                <div className="keyword-head">
                  <h4>{t('wfPptTemplateTitle')}</h4>
                  <Button
                    variant="primary"
                    disabled={anyBusy}
                    data-testid="generate-defense-ppt"
                    onClick={() => {
                      if (wf.slides.some((slide) => slide.userEdited)) {
                        setConfirmSlides(true);
                      } else {
                        void runFrom('visuals', { singleStageOnly: true, generateSlides: true });
                      }
                    }}
                  >
                    {t('wfPptGenerate')}
                  </Button>
                </div>
                <div className="form-grid">
                  <label className="field">
                    {t('wfPptTemplateSelect')}
                    <select
                      data-testid="defense-template-select"
                      value={wf.slideTemplate?.kind === 'uploaded' ? 'uploaded' : wf.slideTemplate?.id ?? 'clean'}
                      disabled={anyBusy}
                      onChange={(event) => {
                        const id = event.target.value as SlideTemplateId;
                        if (Object.hasOwn(SLIDE_TEMPLATES, id)) patchWorkflow(() => ({ slideTemplate: { kind: 'preset', id } }));
                      }}
                    >
                      {Object.entries(SLIDE_TEMPLATES).map(([id, template]) => (
                        <option key={id} value={id}>{template.name}</option>
                      ))}
                      {wf.slideTemplate?.kind === 'uploaded' && <option value="uploaded">{wf.slideTemplate.fileName}</option>}
                    </select>
                  </label>
                  <label className="field">
                    {t('wfPptUploadTemplate')}
                    <input
                      type="file"
                      accept=".pptx,.potx"
                      disabled={anyBusy}
                      data-testid="defense-template-file"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) void uploadSlideTemplate(file);
                      }}
                    />
                  </label>
                </div>
                <div
                  className="ppt-template-preview"
                  data-testid="defense-template-preview"
                  data-background={slideTemplate.palette.background}
                  data-ink={slideTemplate.palette.ink}
                  data-accent={slideTemplate.palette.accent}
                >
                  {[slideTemplate.palette.coverBackground, slideTemplate.palette.background, slideTemplate.palette.accent].map((color, index) => (
                    <span key={index} className="ppt-template-swatch" style={{ backgroundColor: `#${color}` }} aria-hidden="true" />
                  ))}
                  {'sourceUrl' in slideTemplate && (
                    <a href={slideTemplate.sourceUrl} target="_blank" rel="noreferrer" data-testid="defense-template-source">
                      {t('wfPptOpenReference')}
                    </a>
                  )}
                </div>
                <p className="help">{wf.slideTemplate?.kind === 'uploaded' ? t('wfPptImportedHelp') : t('wfPptTemplateHelp')}</p>
                {confirmSlides && (
                  <div className="callout" role="alert">
                    <p>{t('wfPptReplaceSlides')}</p>
                    <div className="actions">
                      <Button disabled={anyBusy} onClick={() => setConfirmSlides(false)}>{t('wfPptKeepSlides')}</Button>
                      <Button variant="danger" disabled={anyBusy} onClick={() => void runFrom('visuals', { singleStageOnly: true, generateSlides: true })}>
                        {t('wfPptReplaceConfirm')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Structured Tables */}
              <div className="stage-record">
                <div className="keyword-head">
                  <h4>{t('wfVisualsTablesTitle', { count: wf.tables.length })}</h4>
                  <Button
                    disabled={anyBusy}
                    onClick={() => {
                      const nextTable: WorkflowTable = {
                        id: crypto.randomUUID(),
                        number: `表 ${wf.tables.length + 1}`,
                        title: '自定义实验数据三线表',
                        headers: ['组别', '条件', '实测指标'],
                        rows: [
                          ['对照组', '默认条件', '待填实测值'],
                          ['实验组', '改进条件', '待填实测值'],
                        ],
                        note: '请填写来自本人实验的真实数值。',
                        sourceFile: '手动新建',
                        userEdited: true,
                      };
                      patchWorkflow((curWf) => ({
                        stageOverrides: { ...curWf.stageOverrides, visuals: true },
                        tables: [...curWf.tables, nextTable],
                      }));
                    }}
                  >
                    {t('wfVisualsAddTable')}
                  </Button>
                </div>
                {wf.tables.length === 0 ? (
                  <p className="help">{t('wfVisualsNoTables')}</p>
                ) : (
                  wf.tables.map((tbl) => (
                    <article className="visual-item-card" key={tbl.id}>
                      <div className="keyword-head">
                        <input
                          value={tbl.title}
                          disabled={anyBusy}
                          aria-label={tbl.number}
                          onChange={(event) => {
                            const title = event.target.value;
                            patchWorkflow((curWf) => ({
                              stageOverrides: { ...curWf.stageOverrides, visuals: true },
                              tables: curWf.tables.map((item) =>
                                item.id === tbl.id ? { ...item, title, userEdited: true } : item,
                              ),
                            }));
                          }}
                        />
                        <Button
                          disabled={anyBusy}
                          onClick={() =>
                            patchWorkflow((curWf) => ({
                              stageOverrides: { ...curWf.stageOverrides, visuals: true },
                              tables: curWf.tables.filter((item) => item.id !== tbl.id),
                            }))
                          }
                        >
                          {t('libraryBtnRemove')}
                        </Button>
                      </div>
                      <div className="table-scroll">
                        <table className="three-line-table">
                          <thead>
                            <tr>
                              {tbl.headers.map((h, i) => (
                                <th key={i}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {tbl.rows.slice(0, 8).map((row, rIdx) => (
                              <tr key={rIdx}>
                                {tbl.headers.map((_, cIdx) => (
                                  <td key={cIdx}>{row[cIdx] ?? ''}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="help">{tbl.note}</p>
                    </article>
                  ))
                )}
              </div>

              {/* Figures & Replaceable Images */}
              <div className="stage-record">
                <h4>{t('wfVisualsFiguresTitle', { count: wf.figures.length })}</h4>
                {wf.figures.length === 0 ? (
                  <p className="help">{t('wfVisualsNoFigures')}</p>
                ) : (
                  wf.figures.map((fig: WorkflowFigure) => (
                    <article className="visual-item-card" key={fig.id} data-testid="workflow-figure-card">
                      <div className="keyword-head">
                        <strong>{fig.number} · {fig.title}</strong>
                        <div className="actions">
                          {fig.kind === 'chart' && (
                            <Button
                              disabled={anyBusy}
                              onClick={() =>
                                patchWorkflow((curWf) => ({
                                  stageOverrides: { ...curWf.stageOverrides, visuals: true },
                                  figures: curWf.figures.map((item) =>
                                    item.id === fig.id
                                      ? { ...item, chartType: item.chartType === 'line' ? 'bar' : 'line', userEdited: true }
                                      : item,
                                  ),
                                }))
                              }
                            >
                              {fig.chartType === 'line' ? t('wfVisualsChartBar') : t('wfVisualsChartLine')}
                            </Button>
                          )}
                          <label className="btn ghost file-btn">
                            {t('wfVisualsReplaceImage')}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              disabled={anyBusy}
                              onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = '';
                                if (file) void replaceFigureImage(fig.id, file);
                              }}
                            />
                          </label>
                          <Button
                            disabled={anyBusy}
                            onClick={() =>
                              patchWorkflow((curWf) => ({
                                stageOverrides: { ...curWf.stageOverrides, visuals: true },
                                figures: curWf.figures.filter((item) => item.id !== fig.id),
                              }))
                            }
                          >
                            {t('libraryBtnRemove')}
                          </Button>
                        </div>
                      </div>
                      {fig.kind === 'uploaded' && fig.imageDataUrl ? (
                        <img className="figure-preview" src={fig.imageDataUrl} alt={fig.caption} />
                      ) : fig.kind === 'chart' && fig.data?.length ? (
                        <img
                          className="figure-preview chart-svg-preview"
                          src={svgToDataUrl(renderChartSvg(fig))}
                          alt={fig.title}
                        />
                      ) : null}
                      <label className="field">
                        图注（可编辑）
                        <input
                          value={fig.caption}
                          disabled={anyBusy}
                          onChange={(event) => {
                            const caption = event.target.value;
                            patchWorkflow((curWf) => ({
                              stageOverrides: { ...curWf.stageOverrides, visuals: true },
                              figures: curWf.figures.map((item) =>
                                item.id === fig.id ? { ...item, caption, userEdited: true } : item,
                              ),
                            }));
                          }}
                        />
                      </label>
                    </article>
                  ))
                )}
              </div>

              {/* PPT Slides Editor */}
              <div className="stage-record">
                <div className="keyword-head">
                  <h4>{t('wfVisualsSlidesTitle', { count: wf.slides.length })}</h4>
                  <Button
                    disabled={anyBusy}
                    data-testid="add-slide-btn"
                    onClick={() => {
                      const nextSlide: WorkflowSlide = {
                        id: crypto.randomUUID(),
                        title: `第 ${wf.slides.length + 1} 页 · 补充汇报`,
                        bullets: ['要点 1（请基于真实实验或文献补充）'],
                        speakerNotes: '',
                        layout: 'bullets',
                        userEdited: true,
                      };
                      patchWorkflow((curWf) => ({
                        stageOverrides: { ...curWf.stageOverrides, visuals: true },
                        slides: [...curWf.slides, nextSlide],
                      }));
                    }}
                  >
                    {t('wfVisualsAddSlide')}
                  </Button>
                </div>
                {wf.slides.map((slide, idx) => (
                  <article className="visual-item-card" key={slide.id} data-testid={`slide-card-${idx}`}>
                    <div className="keyword-head">
                      <input
                        className="section-heading-input"
                        value={slide.title}
                        disabled={anyBusy}
                        onChange={(event) => {
                          const title = event.target.value;
                          patchWorkflow((curWf) => ({
                            stageOverrides: { ...curWf.stageOverrides, visuals: true },
                            slides: curWf.slides.map((s) => (s.id === slide.id ? { ...s, title, userEdited: true } : s)),
                          }));
                        }}
                      />
                      <Button
                        disabled={anyBusy}
                        onClick={() =>
                          patchWorkflow((curWf) => ({
                            stageOverrides: { ...curWf.stageOverrides, visuals: true },
                            slides: curWf.slides.filter((s) => s.id !== slide.id),
                          }))
                        }
                      >
                        {t('libraryBtnRemove')}
                      </Button>
                    </div>
                    <label className="field">
                      {t('wfPptSlideLayout')}
                      <select
                        value={slide.layout}
                        disabled={anyBusy || Boolean(slide.figureId || slide.tableId)}
                        onChange={(event) => {
                          const layout = event.target.value as WorkflowSlide['layout'];
                          patchWorkflow((curWf) => ({
                            stageOverrides: { ...curWf.stageOverrides, visuals: true },
                            slides: curWf.slides.map((s) => s.id === slide.id ? { ...s, layout, userEdited: true } : s),
                          }));
                        }}
                      >
                        {idx === 0 && <option value="cover">{t('wfPptLayoutCover')}</option>}
                        <option value="bullets">{t('wfPptLayoutBullets')}</option>
                        <option value="comparison">{t('wfPptLayoutCompare')}</option>
                        <option value="takeaway">{t('wfPptLayoutTakeaway')}</option>
                        <option value="visual">{t('wfPptLayoutVisual')}</option>
                        <option value="summary">{t('wfPptLayoutSummary')}</option>
                      </select>
                    </label>
                    <label className="field">
                      幻灯片要点（每行一条）
                      <textarea
                        rows={3}
                        value={slide.bullets.join('\n')}
                        disabled={anyBusy}
                        onChange={(event) => {
                          const bullets = event.target.value.split('\n').filter((l) => l.trim());
                          patchWorkflow((curWf) => ({
                            stageOverrides: { ...curWf.stageOverrides, visuals: true },
                            slides: curWf.slides.map((s) => (s.id === slide.id ? { ...s, bullets, userEdited: true } : s)),
                          }));
                        }}
                      />
                    </label>
                    <label className="field">
                      演讲备注
                      <input
                        value={slide.speakerNotes}
                        disabled={anyBusy}
                        onChange={(event) => {
                          const speakerNotes = event.target.value;
                          patchWorkflow((curWf) => ({
                            stageOverrides: { ...curWf.stageOverrides, visuals: true },
                            slides: curWf.slides.map((s) =>
                              s.id === slide.id ? { ...s, speakerNotes, userEdited: true } : s,
                            ),
                          }));
                        }}
                      />
                    </label>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* STAGE 5: Honest Quality Review (NOT 降重/降AI) */}
          {openPanel === 'quality' && (
            <div className="stage-output workflow-active-stage" data-testid="stage-panel-4">
              <h3>5 · {t('wfStageQuality')}</h3>
              {renderStageActionBar('quality', 4)}

              <div className="callout" data-testid="quality-ethical-banner">
                <strong>{t('wfQualityBannerTitle')}</strong>
                <p>{qualityReport?.ethicalNotice}</p>
              </div>

              {qualityReport && (
                <>
                  <p className="status-line meta-num">
                    {t('wfQualitySummaryCounts', {
                      total: qualityReport.issues.length,
                      open: qualityReport.issues.filter((i) => !i.resolved).length,
                      resolved: qualityReport.issues.filter((i) => i.resolved).length,
                    })}
                  </p>
                  {qualityReport.aiSummary && <p className="callout">{qualityReport.aiSummary}</p>}
                  {qualityReport.issues.length === 0 ? (
                    <p className="callout ok">{t('wfQualityNoIssues')}</p>
                  ) : (
                    <div className="stage-records">
                      {qualityReport.issues.map((issue) => (
                        <article
                          key={issue.id}
                          className={issue.resolved ? 'stage-record quality-issue is-resolved' : 'stage-record quality-issue'}
                          data-testid="quality-issue-card"
                        >
                          <div className="keyword-head">
                            <div className="keyword-title-row">
                              <span
                                className={
                                  issue.severity === 'high'
                                    ? 'badge unsupported'
                                    : issue.severity === 'medium'
                                      ? 'badge demo'
                                      : 'badge'
                                }
                              >
                                {t(CATEGORY_KEY[issue.category])}
                              </span>
                              <strong>{issue.location}</strong>
                              {issue.similarityScore !== undefined && (
                                <span className="badge meta-num">相似度 {Math.round(issue.similarityScore * 100)}%</span>
                              )}
                            </div>
                            <Button onClick={() => setActivePanel('typeset')}>
                              {t('wfQualityJumpEdit')}
                            </Button>
                          </div>
                          <blockquote>{issue.excerpt}</blockquote>
                          <p>{issue.detail}</p>
                          <p className="help">
                            <strong>诚实修改建议：</strong>
                            {issue.honestGuidance}
                          </p>
                          <div className="quality-resolve-row">
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={issue.resolved}
                                disabled={anyBusy}
                                onChange={(event) => {
                                  const resolved = event.target.checked;
                                  patchWorkflow((curWf, current) => {
                                    const baseReport = getCurrentQualityReview(current);
                                    return {
                                      stageOverrides: { ...curWf.stageOverrides, quality: true },
                                      quality: {
                                        ...baseReport,
                                        userEdited: true,
                                        issues: baseReport.issues.map((item) =>
                                          item.id === issue.id ? { ...item, resolved } : item,
                                        ),
                                      },
                                    };
                                  });
                                }}
                              />
                              {t('wfQualityMarkResolved')}
                            </label>
                            <input
                              value={issue.userNote ?? ''}
                              placeholder={t('wfQualityNotePlaceholder')}
                              disabled={anyBusy}
                              onChange={(event) => {
                                const userNote = event.target.value;
                                patchWorkflow((curWf, current) => {
                                  const baseReport = getCurrentQualityReview(current);
                                  return {
                                    stageOverrides: { ...curWf.stageOverrides, quality: true },
                                    quality: {
                                      ...baseReport,
                                      userEdited: true,
                                      issues: baseReport.issues.map((item) =>
                                        item.id === issue.id ? { ...item, userNote } : item,
                                      ),
                                    },
                                  };
                                });
                              }}
                            />
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* STAGE 6: Two-Package Export (正式版 + AI 协作版) */}
          {openPanel === 'export' && (
            <div className="stage-output workflow-active-stage" data-testid="stage-panel-5">
              <h3>6 · {t('wfStageExport')}</h3>
              {renderStageActionBar('export', 5)}
              {exportNotice && <p className="callout ok" role="status">{exportNotice}</p>}

              <div className="export-two-grid">
                <article className="export-pkg-card" data-testid="export-formal-card">
                  <div className="keyword-title-row">
                    <span className="badge oa">正式版</span>
                    <h4>{t('wfExportFormalTitle')}</h4>
                  </div>
                  <p className="help">{t('wfExportFormalDesc')}</p>
                  <div className="actions">
                    <Button
                      variant="primary"
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('formal-zip')}
                      data-testid="export-formal-zip-btn"
                    >
                      {exportBusy === 'formal-zip' ? t('exportGenerating') : t('wfExportFormalZipBtn')}
                    </Button>
                    <Button
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('formal-docx')}
                      data-testid="export-formal-docx-btn"
                    >
                      {exportBusy === 'formal-docx' ? t('exportGenerating') : t('wfExportFormalDocxBtn')}
                    </Button>
                    <Button
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('formal-md')}
                      data-testid="export-formal-md-btn"
                    >
                      {t('wfExportFormalMdBtn')}
                    </Button>
                    <Button disabled={Boolean(exportBusy)} onClick={() => void handleExport('pptx')}>
                      {exportBusy === 'pptx' ? t('wfVisualsExportingPptx') : t('wfVisualsDownloadPptx')}
                    </Button>
                  </div>
                  <div className="actions">
                    <Button disabled={Boolean(exportBusy)} onClick={() => void handleExport('gbt')}>
                      {t('exportGbtTxt')}
                    </Button>
                    <Button disabled={Boolean(exportBusy)} onClick={() => void handleExport('bib')}>
                      {t('exportBib')}
                    </Button>
                    <Button disabled={Boolean(exportBusy)} onClick={() => void handleExport('ris')}>
                      {t('exportRis')}
                    </Button>
                  </div>
                </article>

                <article className="export-pkg-card" data-testid="export-collab-card">
                  <div className="keyword-title-row">
                    <span className="badge zh">AI 协作版</span>
                    <h4>{t('wfExportCollabTitle')}</h4>
                  </div>
                  <p className="help">{t('wfExportCollabDesc')}</p>
                  <div className="actions">
                    <Button
                      variant="primary"
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('collab-zip')}
                      data-testid="export-collab-zip-btn"
                    >
                      {exportBusy === 'collab-zip' ? t('exportGenerating') : t('wfExportCollabZipBtn')}
                    </Button>
                    <Button
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('collab-json')}
                      data-testid="export-collab-json-btn"
                    >
                      {t('wfExportCollabJsonBtn')}
                    </Button>
                    <Button
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('collab-md')}
                      data-testid="export-collab-md-btn"
                    >
                      {t('wfExportCollabMdBtn')}
                    </Button>
                    <Button
                      disabled={Boolean(exportBusy)}
                      onClick={() => void handleExport('copy-prompt')}
                      data-testid="export-copy-prompt-btn"
                    >
                      {t('wfExportCopyPromptBtn')}
                    </Button>
                  </div>
                  {handoffPreview && (
                    <details className="continuation-preview">
                      <summary>{t('wfExportPromptPreviewTitle')}</summary>
                      <pre className="refs-pre">{handoffPreview.continuationPrompt}</pre>
                    </details>
                  )}
                </article>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}
