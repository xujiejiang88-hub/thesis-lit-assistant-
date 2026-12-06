import { useRef, useState, type FormEvent } from 'react';
import type { useProjects } from '../hooks/useProjects';
import { useI18n, type MessageKey } from '../i18n';
import { cnkiSearchUrl, doiUrl, googleScholarSearchUrl, paperLandingUrl } from '../lib/externalLinks';
import { formatGbtList } from '../lib/gbt7714';
import { describeActiveBackend } from '../lib/llm';
import { runPipeline } from '../lib/pipeline';
import { deepenPaper, deepenSection, regenerateReviewSection, summarizeOnePaper } from '../lib/pipelineAi';
import {
  addPaperToProject,
  getOverrides,
  hasStageOverride,
  invalidateStages,
  newProject,
  projectReferences,
  reorderScreening,
  screenedPapers,
  SELECT_LIMIT,
  STAGES,
  type Project,
} from '../lib/pipelineModel';
import type { PromptSettings } from '../lib/prompts';
import type { LlmConfig } from '../lib/providers';
import {
  parseReviewSections,
  replaceReviewSection,
  serializeReviewSections,
  verifyReview,
} from '../lib/review';
import { sortPapers } from '../lib/search';
import { safeHttpUrl } from '../lib/text';
import type { DeepNote, KeywordSuggestion, Paper, PaperSummary, SortKey } from '../types';
import { Button } from './Button';
import { ProjectExports } from './ProjectExports';

type Workspace = ReturnType<typeof useProjects>;

const STAGE_KEYS: readonly MessageKey[] = [
  'pipelineStage0',
  'pipelineStage1',
  'pipelineStage2',
  'pipelineStage3',
  'pipelineStage4',
  'pipelineStage5',
  'pipelineStage6',
];

const STAGE_DESC_KEYS: readonly MessageKey[] = [
  'pipelineStageDesc0',
  'pipelineStageDesc1',
  'pipelineStageDesc2',
  'pipelineStageDesc3',
  'pipelineStageDesc4',
  'pipelineStageDesc5',
  'pipelineStageDesc6',
];

const SUMMARY_FIELDS: readonly [keyof Pick<PaperSummary, 'question' | 'method' | 'findings' | 'limitations' | 'relevance'>, MessageKey][] = [
  ['question', 'summaryQuestion'],
  ['method', 'summaryMethod'],
  ['findings', 'summaryFindings'],
  ['limitations', 'summaryLimitations'],
  ['relevance', 'summaryRelevance'],
];

const DEEP_FIELDS: readonly [keyof Pick<DeepNote, 'question' | 'method' | 'findings' | 'limitations' | 'relevance'>, MessageKey][] = [
  ['question', 'summaryQuestion'],
  ['method', 'summaryMethod'],
  ['findings', 'summaryFindings'],
  ['limitations', 'summaryLimitations'],
  ['relevance', 'summaryRelevance'],
];

const KEYWORD_FIELDS: readonly [keyof KeywordSuggestion, MessageKey][] = [
  ['englishKeywords', 'keywordsEnTitle'],
  ['chineseKeywords', 'keywordsZhTitle'],
  ['booleanQueryEn', 'keywordsBoolEn'],
  ['booleanQueryZh', 'keywordsBoolZh'],
  ['suggestedQuery', 'pipelineFieldSuggestedQuery'],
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

interface Props {
  workspace: Workspace;
  config: LlmConfig;
  bridgeEngine?: string | null;
  prompts: PromptSettings;
  email: string;
  libraryPapers: Paper[];
  libraryImports: Paper[];
  onSettings: () => void;
  onImport: () => void;
  onSave: (paper: Paper, summary?: PaperSummary) => void;
  onPreviewPdf?: (paper: Paper, url: string) => void;
}

export function PipelineView({
  workspace,
  config,
  bridgeEngine = null,
  prompts,
  email,
  libraryPapers,
  libraryImports,
  onSettings,
  onImport,
  onSave,
  onPreviewPdf,
}: Props) {
  const { t } = useI18n();
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<Project['mode']>('auto');
  const [includeImports, setIncludeImports] = useState(true);
  const [useS2, setUseS2] = useState(false);
  const [inputError, setInputError] = useState('');
  const [liveAction, setLiveAction] = useState('');
  const [pauseQueued, setPauseQueued] = useState(false);
  const [openStage, setOpenStage] = useState<number | null>(null);
  const [confirmRerunStage, setConfirmRerunStage] = useState<number | null>(null);
  const [paperSort, setPaperSort] = useState<SortKey>('relevance');
  const [paperFilterText, setPaperFilterText] = useState('');
  const [reviewMode, setReviewMode] = useState<'outline' | 'markdown'>('outline');
  const [sectionPrompts, setSectionPrompts] = useState<Record<number, string>>({});
  const [oaExcerpts, setOaExcerpts] = useState<Record<string, string>>({});
  const [itemBusy, setItemBusy] = useState<string | null>(null);
  const [itemError, setItemError] = useState('');
  const [steeringInput, setSteeringInput] = useState<string | null>(null);

  const pauseRequestedRef = useRef(false);
  const steeringRef = useRef('');

  const { project, projects, busy, loading, storageError, edit, execute } = workspace;
  const activeSteering = steeringInput ?? project?.steering ?? '';
  steeringRef.current = activeSteering;
  const backendLabel = describeActiveBackend(config, bridgeEngine);
  const anyBusy = busy || Boolean(itemBusy);

  function requireBackend(stageNeeded = true): boolean {
    if (stageNeeded && !config.apiKey.trim()) {
      setInputError(t('pipelineNeedKeyResume'));
      onSettings();
      return false;
    }
    return true;
  }

  const run = (
    id?: string,
    opts?: { forceStages?: number[]; singleStageOnly?: boolean },
  ) => {
    pauseRequestedRef.current = false;
    setPauseQueued(false);
    setConfirmRerunStage(null);
    setItemError('');
    return execute(async (snapshot, signal, save) => {
      const prepared = steeringRef.current !== (snapshot.steering ?? '')
        ? await save({ ...snapshot, steering: steeringRef.current })
        : snapshot;
      try {
        await runPipeline(prepared, config, email, signal, save, {
          prompts,
          getSteering: () => steeringRef.current,
          shouldPauseAfterStage: () => pauseRequestedRef.current,
          forceStages: opts?.forceStages ? new Set(opts.forceStages) : undefined,
          singleStageOnly: opts?.singleStageOnly,
          backendLabel,
          onAction: (message) => setLiveAction(message),
        });
      } finally {
        setLiveAction('');
        pauseRequestedRef.current = false;
        setPauseQueued(false);
      }
    }, id);
  };

  function stageLabel(index: number): string {
    const key = STAGE_KEYS[index];
    return key ? t(key) : STAGES[index] ?? t('pipelinePendingStart');
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic.trim()) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const prepare = button instanceof HTMLButtonElement && button.value === 'prepare';
    if (!prepare && !config.apiKey.trim()) {
      setInputError(t('pipelineNeedKeyStart'));
      onSettings();
      return;
    }
    setInputError('');
    const next = newProject(topic, mode, { includeImports, useS2, imports: libraryImports });
    workspace.create(next);
    setSteeringInput('');
    if (!prepare) void run(next.id);
    else setOpenStage(0);
  }

  function resume() {
    if (!requireBackend(project?.stage !== undefined && project.stage <= 4)) return;
    setInputError('');
    void run();
  }

  function requestRerunStage(stage: number) {
    if (!project || anyBusy) return;
    if (hasStageOverride(project, stage)) {
      setConfirmRerunStage(stage);
      return;
    }
    executeRerunStage(stage, false);
  }

  function executeRerunStage(stage: number, overwriteOverrides: boolean) {
    if (!project || anyBusy) return;
    if (!requireBackend(stage <= 4)) return;
    setConfirmRerunStage(null);
    setInputError('');
    void execute(async (snapshot, signal, save) => {
      const reset = invalidateStages(snapshot, stage, { preserveOverrides: !overwriteOverrides });
      const saved = await save({ ...reset, stage, steering: steeringRef.current });
      try {
        await runPipeline(saved, config, email, signal, save, {
          prompts,
          getSteering: () => steeringRef.current,
          shouldPauseAfterStage: () => pauseRequestedRef.current,
          forceStages: overwriteOverrides ? new Set([stage]) : undefined,
          singleStageOnly: true,
          backendLabel,
          onAction: (message) => setLiveAction(message),
        });
      } finally {
        setLiveAction('');
      }
    });
  }

  function approveAndContinue(stage: number) {
    if (!project || anyBusy) return;
    const nextStage = Math.min(STAGES.length, Math.max(project.stage, stage + 1));
    if (nextStage < STAGES.length && !requireBackend(nextStage <= 4)) return;
    setConfirmRerunStage(null);
    setInputError('');
    void execute(async (snapshot, signal, save) => {
      const updated = await save({
        ...snapshot,
        stage: nextStage,
        status: nextStage >= STAGES.length ? 'done' : 'ready',
        error: '',
        steering: steeringRef.current,
      });
      if (nextStage >= STAGES.length) return;
      try {
        await runPipeline(updated, config, email, signal, save, {
          prompts,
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

  function editKeyword(key: keyof KeywordSuggestion, text: string) {
    edit((current) => {
      const base: KeywordSuggestion = current.keywords ?? {
        englishKeywords: [],
        chineseKeywords: [],
        booleanQueryEn: '',
        booleanQueryZh: '',
        suggestedQuery: '',
      };
      return {
        ...current,
        keywords: {
          ...base,
          [key]: Array.isArray(base[key]) ? text.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : text,
        },
        overrides: { ...getOverrides(current), keywords: true },
      };
    });
  }

  function editReview(current: Project, text: string, sectionKey?: string): Project {
    const checked = verifyReview(text, screenedPapers(current));
    const ov = getOverrides(current);
    return {
      ...current,
      overrides: {
        ...ov,
        review: true,
        ...(sectionKey ? { reviewSections: { ...ov.reviewSections, [sectionKey]: true } } : {}),
      },
      review: {
        ...checked,
        text,
        invalidNumbers: [...new Set([...(current.review?.invalidNumbers ?? []), ...checked.invalidNumbers])],
        unknownDois: [...new Set([...(current.review?.unknownDois ?? []), ...checked.unknownDois])],
      },
    };
  }

  async function regenerateOneSummary(paper: Paper) {
    if (!project || anyBusy) return;
    if (!requireBackend(true)) return;
    setItemBusy(`summary:${paper.id}`);
    setItemError('');
    setLiveAction(`正在通过 ${backendLabel} 重新生成《${paper.title.slice(0, 36)}》的结构化总结…`);
    try {
      await execute(async (current, signal, save) => {
        const summary = await summarizeOnePaper(config, current.topic, paper, signal, {
          prompts,
          steering: steeringRef.current,
        });
        const ov = getOverrides(current);
        const nextSummaryOv = { ...(ov.summaries ?? {}) };
        delete nextSummaryOv[paper.id];
        await save({
          ...current,
          summaries: { ...current.summaries, [paper.id]: summary },
          overrides: { ...ov, summaries: nextSummaryOv },
        });
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : t('errSummaryFailed'));
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  async function runDeepenPaper(paper: Paper) {
    if (!project || anyBusy) return;
    if (!requireBackend(true)) return;
    setItemBusy(`deep-paper:${paper.id}`);
    setItemError('');
    setLiveAction(`正在通过 ${backendLabel} 精读《${paper.title.slice(0, 36)}》（仅依据真实摘要与合法 OA 文本）…`);
    try {
      await execute(async (current, signal, save) => {
        const note = await deepenPaper({
          config,
          topic: current.topic,
          paper,
          oaText: oaExcerpts[paper.id],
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
      setItemError(error instanceof Error ? error.message : '单篇精读失败，请重试。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  async function runRestyleSection(sectionIndex: number, heading: string, body: string, allHeadings: string[]) {
    if (!project?.review || anyBusy) return;
    if (!requireBackend(true)) return;
    setItemBusy(`section-restyle:${sectionIndex}`);
    setItemError('');
    setLiveAction(`正在通过 ${backendLabel} 改写综述小节「${heading}」并执行引文门控核验…`);
    try {
      await execute(async (current, signal, save) => {
        if (!current.review) return;
        const selectedNow = screenedPapers(current);
        const next = await regenerateReviewSection({
          config,
          topic: current.topic,
          heading,
          currentBody: body,
          otherHeadings: allHeadings.filter((_, idx) => idx !== sectionIndex),
          papers: selectedNow,
          summaries: current.summaries,
          sectionInstruction: sectionPrompts[sectionIndex],
          prompts,
          steering: steeringRef.current,
          signal,
        });
        const mergedMarkdown = replaceReviewSection(current.review.text, sectionIndex, next.heading, next.body);
        const checked = verifyReview(mergedMarkdown, selectedNow);
        const ov = getOverrides(current);
        await save({
          ...current,
          overrides: {
            ...ov,
            review: true,
            reviewSections: { ...ov.reviewSections, [next.heading]: true },
          },
          review: {
            ...checked,
            text: mergedMarkdown,
            invalidNumbers: [...new Set([...current.review.invalidNumbers, ...checked.invalidNumbers])],
            unknownDois: [...new Set([...current.review.unknownDois, ...checked.unknownDois])],
          },
        });
      });
    } catch (error) {
      setItemError(error instanceof Error ? error.message : '单节改写失败，请重试。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  async function runDeepenSection(heading: string, body: string) {
    if (!project || anyBusy) return;
    if (!requireBackend(true)) return;
    setItemBusy(`deep-section:${heading}`);
    setItemError('');
    setLiveAction(`正在通过 ${backendLabel} 深度梳理「${heading}」小节（严格基于已纳入文献摘要）…`);
    try {
      await execute(async (current, signal, save) => {
        const note = await deepenSection({
          config,
          topic: current.topic,
          heading,
          sectionBody: body,
          papers: screenedPapers(current),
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
      setItemError(error instanceof Error ? error.message : '分节深度笔记生成失败，请重试。');
    } finally {
      setItemBusy(null);
      setLiveAction('');
    }
  }

  const selected = project ? screenedPapers(project) : [];
  const paperIndex = new Map(project?.papers.map((paper) => [paper.id, paper]));
  const fallbackReview = project?.stage === 4 && project.status === 'failed';
  const recovered = project?.status === 'running' && !busy;
  const showReview = Boolean(project?.review || fallbackReview);
  const completedStages = project ? Math.min(project.stage, STAGES.length) : 0;
  const reviewUnsupportedClaims =
    project?.review?.text.trim() ? verifyReview(project.review.text, selected).unsupportedClaims ?? [] : [];
  const parsedReview = project?.review?.text.trim() ? parseReviewSections(project.review.text) : null;
  const activeStatusMessage = liveAction || project?.activeAction || '';
  const projectPaperIds = new Set(project?.papers.map((p) => p.id) ?? []);
  const addableLibraryPapers = libraryPapers.filter((p) => !projectPaperIds.has(p.id));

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

  const externalQuery =
    project?.queries.find((q) => q.trim()) ||
    project?.keywords?.suggestedQuery ||
    project?.topic ||
    '';

  const sourceLabel = (source: Paper['sources'][number]) => {
    if (source === 'openalex') return 'OpenAlex';
    if (source === 'crossref') return 'Crossref';
    if (source === 'semanticscholar') return t('paperBadgeS2');
    return t('paperBadgeImported');
  };

  function renderStageActionBar(stageIndex: number) {
    if (!project) return null;
    const overridden = hasStageOverride(project, stageIndex);
    const confirming = confirmRerunStage === stageIndex;
    return (
      <div className="stage-action-bar" data-testid={`stage-actions-${stageIndex}`}>
        <div className="stage-action-meta">
          {overridden ? (
            <span className="badge override" data-testid={`stage-override-badge-${stageIndex}`}>
              {t('pipelineOverrideBadge')}
            </span>
          ) : null}
        </div>
        <div className="stage-action-btns">
          <Button
            disabled={anyBusy}
            onClick={() => setOpenStage(stageIndex)}
            data-testid={`stage-edit-btn-${stageIndex}`}
          >
            {t('pipelineStageBtnEdit')}
          </Button>
          <Button
            disabled={anyBusy}
            onClick={() => requestRerunStage(stageIndex)}
            data-testid={`stage-rerun-btn-${stageIndex}`}
          >
            {t('pipelineStageBtnRerun')}
          </Button>
          {stageIndex < STAGES.length - 1 ? (
            <Button
              variant="primary"
              disabled={anyBusy}
              onClick={() => approveAndContinue(stageIndex)}
              data-testid={`stage-approve-btn-${stageIndex}`}
            >
              {t('pipelineStageBtnApproveContinue')}
            </Button>
          ) : null}
        </div>
        {confirming ? (
          <div className="callout warn stage-override-confirm" role="alert" data-testid={`stage-confirm-rerun-${stageIndex}`}>
            <p>{t('pipelineOverrideProtectHint')}</p>
            <div className="actions">
              <Button variant="primary" onClick={() => executeRerunStage(stageIndex, false)}>
                {t('pipelineBtnKeepEditsRerun')}
              </Button>
              <Button variant="danger" onClick={() => executeRerunStage(stageIndex, true)}>
                {t('pipelineBtnConfirmOverwrite')}
              </Button>
              <Button onClick={() => setConfirmRerunStage(null)}>{t('libraryBtnCancel')}</Button>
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
                setOpenStage(null);
                setConfirmRerunStage(null);
                setInputError('');
              }}
            >
              <option value="">{t('pipelineNewProjectOption')}</option>
              {projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.topic} · {item.status === 'done' ? t('pipelineDoneStatus') : stageLabel(item.stage)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!project && (
          <form onSubmit={start}>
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
            <div className="pipeline-options">
              <label className="field">
                {t('pipelineModeLabel')}
                <select value={mode} onChange={(event) => setMode(event.target.value as Project['mode'])}>
                  <option value="auto">{t('pipelineModeAuto')}</option>
                  <option value="step">{t('pipelineModeStep')}</option>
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
              <Button variant="primary" type="submit" disabled={loading || anyBusy || Boolean(storageError)}>
                {t('pipelineBtnStart')}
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
        {loading && (
          <p className="help" role="status">
            {t('pipelineLoadingLocal')}
          </p>
        )}
        {storageError && (
          <p className="callout bad" role="alert">
            {storageError}
          </p>
        )}
        {inputError && (
          <p className="callout bad" role="alert">
            {inputError}
          </p>
        )}
        {workspace.workError && (
          <p className="callout bad" role="alert">
            {workspace.workError}
          </p>
        )}
      </section>

      {project && (
        <section className="panel pipeline-details" aria-labelledby="project-title" data-testid="pipeline-project">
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
                  <option value="auto">{t('pipelineModeAuto')}</option>
                  <option value="step">{t('pipelineModeStep')}</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={project.includeImports}
                  disabled={anyBusy}
                  onChange={(event) =>
                    edit((current) => ({ ...invalidateStages(current, 1), includeImports: event.target.checked }))
                  }
                />
                {t('pipelineIncludeProjectImports', { count: project.imports.length })}
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={project.useS2}
                  disabled={anyBusy}
                  onChange={(event) =>
                    edit((current) => ({ ...invalidateStages(current, 1), useS2: event.target.checked }))
                  }
                />
                {t('pipelineUseS2')}
              </label>
            </div>
          </div>

          <div className="stage-progress-head">
            <span className="status-line meta-num">
              {t('pipelineProgressLabel', { done: completedStages, total: STAGES.length })}
            </span>
            <div
              className="stage-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={STAGES.length}
              aria-valuenow={completedStages}
              aria-label={t('pipelineStagesAria')}
            >
              <div
                className="stage-progress-fill"
                style={{ width: `${Math.round((completedStages / STAGES.length) * 100)}%` }}
              />
            </div>
          </div>

          <ol className="pipeline-stages" aria-label={t('pipelineStagesAria')}>
            {STAGES.map((rawStage, index) => {
              const statusCode =
                index < project.stage
                  ? 'done'
                  : index > project.stage
                    ? 'pending'
                    : recovered
                      ? 'recoverable'
                      : project.status === 'running'
                        ? 'running'
                        : project.status === 'failed'
                          ? 'failed'
                          : project.status === 'cancelled'
                            ? 'cancelled'
                            : 'ready';
              const statusLabel =
                statusCode === 'done'
                  ? t('pipelineStatusDone')
                  : statusCode === 'pending'
                    ? t('pipelineStatusPending')
                    : statusCode === 'recoverable'
                      ? t('pipelineStatusRecoverable')
                      : statusCode === 'running'
                        ? t('pipelineStatusRunning')
                        : statusCode === 'failed'
                          ? t('pipelineStatusFailed')
                          : statusCode === 'cancelled'
                            ? t('pipelineStatusCancelled')
                            : t('pipelineStatusReady');
              const descKey = STAGE_DESC_KEYS[index];
              const overridden = hasStageOverride(project, index);
              return (
                <li
                  key={rawStage}
                  data-status={statusCode}
                  data-overridden={overridden ? 'true' : undefined}
                  onClick={() => setOpenStage(index)}
                  className={openStage === index ? 'is-focused' : undefined}
                >
                  <div className="stage-step-top">
                    <span className="stage-step-num" aria-hidden="true">
                      {index + 1}
                    </span>
                    {overridden ? <span className="stage-override-dot" title={t('pipelineOverrideBadge')} /> : null}
                  </div>
                  <strong>{stageLabel(index)}</strong>
                  {descKey ? <span className="stage-step-desc">{t(descKey)}</span> : null}
                  <span className="stage-step-state">{statusLabel}</span>
                </li>
              );
            })}
          </ol>

          {/* Mid-run steering box: editable before OR during execution */}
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

          {/* Plain-language live status banner */}
          {anyBusy || activeStatusMessage ? (
            <div className="live-status-banner" role="status" aria-live="polite" data-testid="pipeline-live-status">
              <span className="live-pulse" aria-hidden="true" />
              <span>
                <strong>{t('pipelineStatusBannerPrefix')}：</strong>
                {activeStatusMessage || project.progress || stageLabel(project.stage)}
              </span>
            </div>
          ) : (
            <p className="status-line" role="status">
              {recovered ? t('pipelineRecoveredNotice') : project.progress}
            </p>
          )}

          {project.error && (
            <p className="callout bad" role="alert">
              {project.error}
            </p>
          )}
          {itemError && (
            <p className="callout bad" role="alert">
              {itemError}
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
              project.stage < STAGES.length && (
                <Button
                  variant="primary"
                  disabled={Boolean(storageError) || anyBusy}
                  onClick={resume}
                  data-testid="pipeline-primary-run-btn"
                >
                  {project.stage === 0 && project.status === 'ready' && !hasStageOverride(project, 0)
                    ? t('pipelineBtnStart')
                    : project.mode === 'step' && project.status === 'ready'
                      ? t('pipelineStageBtnApproveContinue')
                      : t('pipelineBtnResume')}
                </Button>
              )
            )}
            <Button disabled={anyBusy} onClick={onImport}>
              {t('pipelineBtnImport')}
            </Button>
            {project.imports.length > 0 && project.stage > 1 && project.includeImports && (
              <Button disabled={anyBusy} onClick={() => edit((current) => invalidateStages(current, 1))}>
                {t('pipelineBtnRerunImports')}
              </Button>
            )}
          </div>

          {/* Stage 0: Keywords & Queries (always editable BEFORE search!) */}
          <details
            className="stage-output"
            open={openStage === 0 || (openStage === null && project.stage <= 1 && !busy)}
            data-testid="stage-panel-0"
          >
            <summary>{t('pipelineSectionKeywords')}</summary>
            {renderStageActionBar(0)}
            <p className="help">{t('pipelineEditQueriesHint')}</p>
            <fieldset className="bare-fields" disabled={anyBusy}>
              <div className="stage-grid">
                {KEYWORD_FIELDS.map(([key, labelKey]) => {
                  const value = project.keywords?.[key] ?? '';
                  return (
                    <label className="field" key={key}>
                      {t(labelKey)}
                      <input
                        value={Array.isArray(value) ? value.join(', ') : value}
                        onChange={(event) => editKeyword(key, event.target.value)}
                      />
                    </label>
                  );
                })}
              </div>
              <label className="field">
                {t('pipelineQueriesLabel')}
                <textarea
                  value={project.queries.join('\n')}
                  rows={3}
                  placeholder={project.topic}
                  data-testid="pipeline-queries-textarea"
                  onChange={(event) => {
                    const queries = event.target.value.split('\n');
                    edit((current) => ({
                      ...invalidateStages(current, 1, { preserveOverrides: true }),
                      queries,
                      overrides: { ...getOverrides(current), queries: true },
                    }));
                  }}
                />
              </label>
              <div className="actions">
                <a
                  className="btn ghost"
                  href={googleScholarSearchUrl(externalQuery)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('btnOpenGoogleScholar')}
                </a>
                <a
                  className="btn ghost"
                  href={cnkiSearchUrl(externalQuery)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('btnOpenCnki')}
                </a>
                {project.stage <= 1 && project.searchedQueries.length > 0 && (
                  <Button onClick={() => edit((current) => invalidateStages(current, 1, { preserveOverrides: true }))}>
                    {t('pipelineBtnRerunQueries')}
                  </Button>
                )}
              </div>
              <p className="help external-note">{t('externalSearchNote')}</p>
            </fieldset>
          </details>

          {/* Stage 1: Retrieved Papers */}
          {(project.papers.length > 0 || project.stage >= 1) && (
            <details
              className="stage-output"
              open={openStage === 1 || (openStage === null && project.stage === 2 && !busy)}
              data-testid="stage-panel-1"
            >
              <summary>{t('pipelineSectionPapers', { count: project.papers.length })}</summary>
              {renderStageActionBar(1)}
              <p className="help">{t('pipelinePapersHelp')}</p>
              <div className="post-filter-bar compact">
                <input
                  value={paperFilterText}
                  placeholder={t('postFilterTextPlaceholder')}
                  onChange={(event) => setPaperFilterText(event.target.value)}
                />
                <select value={paperSort} onChange={(event) => setPaperSort(event.target.value as SortKey)}>
                  <option value="relevance">{t('sortRelevance')}</option>
                  <option value="year">{t('sortYear')}</option>
                  <option value="year_asc">{t('sortYearAsc')}</option>
                  <option value="citations">{t('sortCitations')}</option>
                </select>
                {addableLibraryPapers.length > 0 ? (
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
                ) : null}
              </div>
              <div className="stage-records">
                {visibleProjectPapers.map((paper) => {
                  const landing = paperLandingUrl(paper);
                  const pdfLink = safeHttpUrl(paper.pdfUrl ?? null);
                  const oaLink = safeHttpUrl(paper.oaUrl);
                  return (
                    <div className="stage-paper-row" key={paper.id}>
                      <label className="check">
                        <input
                          type="checkbox"
                          disabled={anyBusy}
                          checked={!project.excluded.includes(paper.id)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            edit((current) => ({
                              ...invalidateStages(current, 2, { preserveOverrides: true }),
                              overrides: { ...getOverrides(current), papers: true },
                              excluded: checked
                                ? current.excluded.filter((id) => id !== paper.id)
                                : [...current.excluded, paper.id],
                            }));
                          }}
                        />
                        <span>
                          <strong>{paper.title}</strong>
                          <small className="meta-num">
                            {paper.year ?? t('paperUnknownYear')} · {paper.venue || t('paperUnknownVenue')} ·{' '}
                            {paper.citations == null
                              ? t('paperUnknownCitations')
                              : t('paperCitations', { count: paper.citations })}
                          </small>
                        </span>
                      </label>
                      <div className="badges">
                        {paper.sources.map((src) => (
                          <span className={`badge source-${src}`} key={src}>
                            {sourceLabel(src)}
                          </span>
                        ))}
                        {paper.isOpenAccess ? <span className="badge oa">{t('paperBadgeOa')}</span> : null}
                      </div>
                      <div className="link-row">
                        {paper.doi ? (
                          <a className="link-pill" href={doiUrl(paper.doi)} target="_blank" rel="noreferrer">
                            DOI {paper.doi}
                          </a>
                        ) : null}
                        {landing ? (
                          <a className="link-pill" href={landing} target="_blank" rel="noreferrer">
                            {t('paperLandingLink')}
                          </a>
                        ) : null}
                        {pdfLink ? (
                          <a className="link-pill is-oa" href={pdfLink} target="_blank" rel="noreferrer">
                            {t('paperOaPdfLink')}
                          </a>
                        ) : null}
                        {oaLink && oaLink !== pdfLink ? (
                          <a className="link-pill is-oa" href={oaLink} target="_blank" rel="noreferrer">
                            {t('paperOaPageLink')}
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {!!project.searchWarnings.length && (
            <details className="callout warn">
              <summary>{t('pipelineSearchWarnings', { count: project.searchWarnings.length })}</summary>
              {project.searchWarnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </details>
          )}

          {/* Stage 2: Screening & Ranking (toggle, edit reason, reorder, add) */}
          {!!project.screening.length && (
            <details
              className="stage-output"
              open={openStage === 2 || (openStage === null && project.stage === 3 && !busy)}
              data-testid="stage-panel-2"
            >
              <summary>{t('pipelineSectionScreening', { selected: selected.length, limit: SELECT_LIMIT })}</summary>
              {renderStageActionBar(2)}
              {addableLibraryPapers.length > 0 ? (
                <div className="actions">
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
                </div>
              ) : null}
              <div className="stage-records">
                {project.screening.map((row, idx) => {
                  const paper = paperIndex.get(row.paperId);
                  if (!paper) return null;
                  return (
                    <article className="stage-record" key={row.paperId} data-testid="screening-row">
                      <div className="keyword-head">
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            disabled={anyBusy || (!row.selected && selected.length >= SELECT_LIMIT)}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              edit((current) => ({
                                ...invalidateStages(current, 3, { preserveOverrides: true }),
                                overrides: { ...getOverrides(current), screening: true },
                                screening: current.screening.map((item) =>
                                  item.paperId === row.paperId ? { ...item, selected: checked, userOverride: true } : item,
                                ),
                              }));
                            }}
                          />
                          <span>
                            <strong>{paper.title}</strong>
                            <small className="meta-num">
                              {paper.year ?? t('paperUnknownYear')} · {row.score}/100 ·{' '}
                              {paper.citations == null
                                ? t('paperUnknownCitations')
                                : t('paperCitations', { count: paper.citations })}
                            </small>
                          </span>
                        </label>
                        <div className="reorder-actions">
                          {row.userOverride ? <span className="badge override">{t('pipelineOverrideBadge')}</span> : null}
                          <Button
                            disabled={anyBusy || idx === 0}
                            onClick={() =>
                              edit((current) => ({
                                ...current,
                                overrides: { ...getOverrides(current), screening: true },
                                screening: reorderScreening(current.screening, row.paperId, 'up'),
                              }))
                            }
                            data-testid={`screening-up-${idx}`}
                          >
                            {t('pipelineBtnMoveUp')}
                          </Button>
                          <Button
                            disabled={anyBusy || idx === project.screening.length - 1}
                            onClick={() =>
                              edit((current) => ({
                                ...current,
                                overrides: { ...getOverrides(current), screening: true },
                                screening: reorderScreening(current.screening, row.paperId, 'down'),
                              }))
                            }
                            data-testid={`screening-down-${idx}`}
                          >
                            {t('pipelineBtnMoveDown')}
                          </Button>
                        </div>
                      </div>
                      <label className="field">
                        {t('pipelineScreeningReason')}
                        <input
                          value={row.reason}
                          disabled={anyBusy}
                          onChange={(event) => {
                            const reason = event.target.value;
                            edit((current) => ({
                              ...current,
                              overrides: { ...getOverrides(current), screening: true },
                              screening: current.screening.map((item) =>
                                item.paperId === row.paperId ? { ...item, reason, userOverride: true } : item,
                              ),
                            }));
                          }}
                        />
                      </label>
                      <div className="link-row">
                        {paper.doi && (
                          <a className="link-pill" href={doiUrl(paper.doi)} target="_blank" rel="noreferrer">
                            DOI {paper.doi}
                          </a>
                        )}
                        {paper.pdfUrl && (
                          <a className="link-pill is-oa" href={paper.pdfUrl} target="_blank" rel="noreferrer">
                            {t('paperOaPdfLink')}
                          </a>
                        )}
                      </div>
                      {paper.abstract && (
                        <details>
                          <summary>{t('pipelineOriginalAbstract')}</summary>
                          <p>{paper.abstract}</p>
                        </details>
                      )}
                    </article>
                  );
                })}
              </div>
            </details>
          )}

          {/* Stage 3: Per-paper Summaries + Single Regenerate + 「加深这一篇」 */}
          {!!Object.keys(project.summaries).length && (
            <details
              className="stage-output"
              open={openStage === 3 || (openStage === null && project.stage === 4 && !busy && !fallbackReview)}
              data-testid="stage-panel-3"
            >
              <summary>{t('pipelineSectionSummaries', { count: Object.keys(project.summaries).length })}</summary>
              {renderStageActionBar(3)}
              {selected.flatMap((paper) => {
                const summary = project.summaries[paper.id];
                if (!summary) return [];
                const isEdited = Boolean(getOverrides(project).summaries?.[paper.id]);
                const deepNote = project.deepNotes?.[paper.id];
                return [
                  <details className="stage-record" key={paper.id} data-testid="summary-record">
                    <summary className="evidence-summary">
                      <span>{paper.title}</span>
                      <span className="badges">
                        {isEdited ? <span className="badge override">{t('pipelineOverrideBadge')}</span> : null}
                        {deepNote ? <span className="badge oa">{t('pipelineDeepNoteTitle')}</span> : null}
                      </span>
                    </summary>
                    {summary.caveat && <p className="help">{summary.caveat}</p>}
                    {SUMMARY_FIELDS.map(([key, labelKey]) => (
                      <label className="field" key={key}>
                        {t(labelKey)}
                        <textarea
                          rows={2}
                          disabled={anyBusy || (summary.noAbstract && (key === 'method' || key === 'findings'))}
                          value={summary[key] ?? ''}
                          onChange={(event) => {
                            const value = event.target.value;
                            edit((current) => {
                              const ov = getOverrides(current);
                              return {
                                ...current,
                                overrides: {
                                  ...ov,
                                  summaries: { ...(ov.summaries ?? {}), [paper.id]: true },
                                },
                                summaries: { ...current.summaries, [paper.id]: { ...summary, [key]: value } },
                              };
                            });
                          }}
                        />
                      </label>
                    ))}
                    <details className="deep-oa-toggle">
                      <summary className="help">{t('pipelineDeepOaPasteLabel')}</summary>
                      <textarea
                        rows={2}
                        disabled={anyBusy}
                        value={oaExcerpts[paper.id] ?? ''}
                        placeholder={t('pipelineDeepOaPastePlaceholder')}
                        onChange={(event) => setOaExcerpts((prev) => ({ ...prev, [paper.id]: event.target.value }))}
                      />
                    </details>
                    <div className="actions">
                      <Button
                        disabled={anyBusy}
                        onClick={() => void regenerateOneSummary(paper)}
                        data-testid="regen-one-summary-btn"
                      >
                        {itemBusy === `summary:${paper.id}` ? t('summaryLoading') : t('pipelineBtnRegenOne')}
                      </Button>
                      <Button
                        variant="primary"
                        disabled={anyBusy}
                        onClick={() => void runDeepenPaper(paper)}
                        data-testid="deepen-paper-btn"
                      >
                        {itemBusy === `deep-paper:${paper.id}` ? t('pipelineDeepening') : t('pipelineBtnDeepenPaper')}
                      </Button>
                      <Button onClick={() => onSave(paper, summary)}>{t('pipelineBtnSaveToList')}</Button>
                    </div>
                    {deepNote ? (
                      <div className="deep-note-card" data-testid="paper-deep-note-card">
                        <div className="keyword-head">
                          <h4>{t('pipelineDeepNoteTitle')}</h4>
                          <span className="badge oa">
                            {deepNote.evidenceSource === 'abstract+oa'
                              ? t('pipelineDeepSourceOa')
                              : deepNote.evidenceSource === 'title-only'
                                ? t('pipelineDeepSourceTitle')
                                : t('pipelineDeepSourceAbstract')}
                          </span>
                        </div>
                        {deepNote.caveat ? <p className="help">{deepNote.caveat}</p> : null}
                        {DEEP_FIELDS.map(([field, labelKey]) => (
                          <label className="field" key={field}>
                            {t(labelKey)}
                            <textarea
                              rows={2}
                              disabled={anyBusy}
                              value={deepNote[field]}
                              onChange={(event) => {
                                const val = event.target.value;
                                edit((current) => ({
                                  ...current,
                                  deepNotes: {
                                    ...(current.deepNotes ?? {}),
                                    [paper.id]: { ...deepNote, [field]: val, userEdited: true },
                                  },
                                }));
                              }}
                            />
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </details>,
                ];
              })}
            </details>
          )}

          {/* Stage 4: Review Outline / Single-Section Restyle / 「加深这一节」 / Markdown */}
          {showReview && (
            <div className="stage-output" data-testid="stage-panel-4">
              <div className="keyword-head">
                <h3>{stageLabel(4)}</h3>
                <div className="nav-view compact-toggle" role="group" aria-label={t('pipelineReviewMarkdown')}>
                  <button
                    type="button"
                    aria-current={reviewMode === 'outline' ? 'page' : undefined}
                    onClick={() => setReviewMode('outline')}
                    data-testid="review-mode-outline"
                  >
                    {t('pipelineReviewModeOutline')}
                  </button>
                  <button
                    type="button"
                    aria-current={reviewMode === 'markdown' ? 'page' : undefined}
                    onClick={() => setReviewMode('markdown')}
                    data-testid="review-mode-markdown"
                  >
                    {t('pipelineReviewModeMarkdown')}
                  </button>
                </div>
              </div>
              {renderStageActionBar(4)}

              {reviewMode === 'outline' && parsedReview ? (
                <div className="review-sections-editor" data-testid="review-sections-editor">
                  <label className="field">
                    {t('pipelineReviewMarkdown')} · 标题
                    <input
                      value={parsedReview.title}
                      disabled={anyBusy}
                      onChange={(event) => {
                        const nextMd = serializeReviewSections({ ...parsedReview, title: event.target.value });
                        edit((current) => editReview(current, nextMd));
                      }}
                    />
                  </label>
                  {parsedReview.sections.map((section, idx) => {
                    const secNote = project.sectionNotes?.[section.heading];
                    const allHeadings = parsedReview.sections.map((s) => s.heading);
                    return (
                      <article className="stage-record review-section-card" key={idx} data-testid={`review-section-${idx}`}>
                        <div className="keyword-head">
                          <input
                            className="section-heading-input"
                            value={section.heading}
                            disabled={anyBusy}
                            aria-label={`小节 ${idx + 1} 标题`}
                            onChange={(event) => {
                              const nextMd = replaceReviewSection(
                                project.review?.text ?? '',
                                idx,
                                event.target.value,
                                section.body,
                              );
                              edit((current) => editReview(current, nextMd, event.target.value));
                            }}
                          />
                          {parsedReview.sections.length > 1 ? (
                            <Button
                              disabled={anyBusy}
                              onClick={() => {
                                const remaining = parsedReview.sections.filter((_, i) => i !== idx);
                                const nextMd = serializeReviewSections({ ...parsedReview, sections: remaining });
                                edit((current) => editReview(current, nextMd));
                              }}
                            >
                              {t('pipelineSectionBtnDelete')}
                            </Button>
                          ) : null}
                        </div>
                        <textarea
                          rows={6}
                          value={section.body}
                          disabled={anyBusy}
                          onChange={(event) => {
                            const nextMd = replaceReviewSection(
                              project.review?.text ?? '',
                              idx,
                              section.heading,
                              event.target.value,
                            );
                            edit((current) => editReview(current, nextMd, section.heading));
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
                            data-testid={`restyle-section-btn-${idx}`}
                          >
                            {itemBusy === `section-restyle:${idx}`
                              ? t('pipelineSectionRestyling')
                              : t('pipelineSectionBtnRestyle')}
                          </Button>
                          <Button
                            variant="primary"
                            disabled={anyBusy}
                            onClick={() => void runDeepenSection(section.heading, section.body)}
                            data-testid={`deepen-section-btn-${idx}`}
                          >
                            {itemBusy === `deep-section:${section.heading}`
                              ? t('pipelineDeepening')
                              : t('pipelineBtnDeepenSection')}
                          </Button>
                        </div>
                        {secNote ? (
                          <div className="deep-note-card" data-testid={`section-deep-note-${idx}`}>
                            <div className="keyword-head">
                              <h4>{t('pipelineDeepSectionTitle')} · {section.heading}</h4>
                              <span className="badge oa">{t('pipelineDeepSourceAbstract')}</span>
                            </div>
                            {secNote.caveat ? <p className="help">{secNote.caveat}</p> : null}
                            {DEEP_FIELDS.map(([field, labelKey]) => (
                              <label className="field" key={field}>
                                {t(labelKey)}
                                <textarea
                                  rows={2}
                                  disabled={anyBusy}
                                  value={secNote[field]}
                                  onChange={(event) => {
                                    const val = event.target.value;
                                    edit((current) => ({
                                      ...current,
                                      sectionNotes: {
                                        ...(current.sectionNotes ?? {}),
                                        [section.heading]: { ...secNote, [field]: val, userEdited: true },
                                      },
                                    }));
                                  }}
                                />
                              </label>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                  <div className="actions">
                    <Button
                      disabled={anyBusy}
                      onClick={() => {
                        const nextSections = [
                          ...parsedReview.sections,
                          { heading: `新增小节 ${parsedReview.sections.length + 1}`, body: '' },
                        ];
                        const nextMd = serializeReviewSections({ ...parsedReview, sections: nextSections });
                        edit((current) => editReview(current, nextMd));
                      }}
                    >
                      + {t('pipelineReviewAddSection')}
                    </Button>
                  </div>
                </div>
              ) : (
                <label className="field">
                  {t('pipelineReviewMarkdown')}
                  <textarea
                    className="draft-editor"
                    value={project.review?.text ?? ''}
                    rows={14}
                    disabled={anyBusy}
                    data-testid="review-markdown-textarea"
                    onChange={(event) => edit((current) => editReview(current, event.target.value))}
                  />
                </label>
              )}

              <div className="actions">
                <Button
                  disabled={anyBusy}
                  onClick={() =>
                    edit((current) =>
                      current.review
                        ? {
                            ...current,
                            review: {
                              ...current.review,
                              text: verifyReview(current.review.text, screenedPapers(current)).text,
                            },
                          }
                        : current,
                    )
                  }
                >
                  {t('pipelineBtnCleanCitations')}
                </Button>
                <Button disabled={anyBusy} onClick={() => requestRerunStage(4)}>
                  {t('pipelineBtnRegenReview')}
                </Button>
              </div>
              {!!project.review?.invalidNumbers.length && (
                <p className="callout warn">
                  {t('pipelineInvalidNumbers', {
                    nums: project.review.invalidNumbers.map((n) => `[${n}]`).join(' '),
                  })}
                </p>
              )}
              {!!project.review?.unknownDois.length && (
                <p className="callout warn">
                  {t('pipelineUnknownDois', { dois: project.review.unknownDois.join('、') })}
                </p>
              )}
              {reviewUnsupportedClaims.length > 0 && (
                <details className="callout warn" open data-testid="review-unsupported-callout">
                  <summary>
                    <span className="badge unsupported">{t('pipelineUnsupportedTag')}</span>{' '}
                    {t('pipelineUnsupportedParagraphs', { count: reviewUnsupportedClaims.length })}
                  </summary>
                  <ul>
                    {reviewUnsupportedClaims.map((snippet, idx) => (
                      <li key={idx}>{snippet}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {/* Stage 5: Open Access */}
          {project.stage >= 5 && (
            <details
              className="stage-output"
              open={openStage === 5 || (openStage === null && project.stage === 6 && !busy)}
              data-testid="stage-panel-5"
            >
              <summary>{t('pipelineSectionOa')}</summary>
              {renderStageActionBar(5)}
              <p className="help">{t('pipelineOaHelp')}</p>
              <ul className="oa-list">
                {selected.map((paper) => {
                  const landing = paperLandingUrl(paper);
                  return (
                    <li key={paper.id}>
                      <span>{paper.title}</span>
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
                        {paper.pdfUrl && (
                          <>
                            <a className="link-pill is-oa" href={paper.pdfUrl} target="_blank" rel="noreferrer">
                              {t('pipelineOaPdfLink')}
                            </a>
                            {onPreviewPdf && (
                              <Button onClick={() => onPreviewPdf(paper, paper.pdfUrl!)}>
                                {t('paperBtnPreviewPdf')}
                              </Button>
                            )}
                          </>
                        )}
                        {paper.oaUrl && (
                          <a className="link-pill is-oa" href={paper.oaUrl} target="_blank" rel="noreferrer">
                            {t('pipelineOaPageLink')}
                          </a>
                        )}
                        <small>{project.oa[paper.id]?.message}</small>
                      </div>
                      <label className="field">
                        {t('pipelinePdfUrlLabel')}
                        <input
                          type="url"
                          disabled={anyBusy}
                          defaultValue={paper.pdfUrl ?? ''}
                          key={paper.pdfUrl ?? ''}
                          onBlur={(event) => {
                            const url = event.target.value.trim();
                            const pdfUrl = safeHttpUrl(url);
                            if (url && !pdfUrl) {
                              event.target.value = paper.pdfUrl ?? '';
                              return;
                            }
                            if (pdfUrl === (paper.pdfUrl ?? null)) return;
                            edit((current) => ({
                              ...current,
                              papers: current.papers.map((entry) =>
                                entry.id === paper.id
                                  ? { ...entry, pdfUrl, isOpenAccess: Boolean(pdfUrl || entry.oaUrl) }
                                  : entry,
                              ),
                            }));
                          }}
                        />
                      </label>
                    </li>
                  );
                })}
              </ul>
              <Button
                disabled={anyBusy}
                onClick={() =>
                  edit((current) => ({
                    ...invalidateStages(current, 5),
                    oa: Object.fromEntries(Object.entries(current.oa).filter(([, state]) => !state.failed)),
                  }))
                }
              >
                {t('pipelineBtnRetryOa')}
              </Button>
            </details>
          )}

          {/* Stage 6: Export */}
          {project.stage >= 6 && !busy && (
            <div className="stage-output" data-testid="stage-panel-6">
              <h3>{t('pipelineSectionDownload')}</h3>
              <details>
                <summary>{t('pipelineRefsHeading', { count: projectReferences(project).length })}</summary>
                <pre className="mono-box">{formatGbtList(projectReferences(project))}</pre>
              </details>
              <ProjectExports project={project} />
            </div>
          )}
        </section>
      )}
    </>
  );
}
