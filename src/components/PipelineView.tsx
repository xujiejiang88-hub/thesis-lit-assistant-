import { useState, type FormEvent } from 'react';
import type { useProjects } from '../hooks/useProjects';
import { useI18n, type MessageKey } from '../i18n';
import { formatGbtList } from '../lib/gbt7714';
import { runPipeline } from '../lib/pipeline';
import {
  invalidateStages,
  newProject,
  projectReferences,
  screenedPapers,
  SELECT_LIMIT,
  STAGES,
  type Project,
} from '../lib/pipelineModel';
import type { LlmConfig } from '../lib/providers';
import { verifyReview } from '../lib/review';
import { safeHttpUrl } from '../lib/text';
import type { KeywordSuggestion, Paper, PaperSummary } from '../types';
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

const SUMMARY_FIELDS: readonly [keyof Pick<PaperSummary, 'question' | 'method' | 'findings' | 'relevance'>, MessageKey][] = [
  ['question', 'summaryQuestion'],
  ['method', 'summaryMethod'],
  ['findings', 'summaryFindings'],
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

interface Props {
  workspace: Workspace;
  config: LlmConfig;
  email: string;
  libraryImports: Paper[];
  onSettings: () => void;
  onImport: () => void;
  onSave: (paper: Paper, summary?: PaperSummary) => void;
  onPreviewPdf?: (paper: Paper, url: string) => void;
}

export function PipelineView({ workspace, config, email, libraryImports, onSettings, onImport, onSave, onPreviewPdf }: Props) {
  const { t } = useI18n();
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<Project['mode']>('auto');
  const [includeImports, setIncludeImports] = useState(true);
  const [useS2, setUseS2] = useState(false);
  const [inputError, setInputError] = useState('');
  const { project, projects, busy, loading, storageError, edit, execute } = workspace;

  const run = (id?: string) => execute((snapshot, signal, save) => runPipeline(snapshot, config, email, signal, save), id);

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
    if (!prepare) void run(next.id);
  }

  function resume() {
    if (project?.stage !== undefined && project.stage <= 4 && !config.apiKey.trim()) {
      setInputError(t('pipelineNeedKeyResume'));
      onSettings();
      return;
    }
    setInputError('');
    void run();
  }

  function editKeyword(key: keyof KeywordSuggestion, text: string) {
    edit((current) =>
      current.keywords
        ? {
            ...current,
            keywords: { ...current.keywords, [key]: Array.isArray(current.keywords[key]) ? text.split(/[,，]/) : text },
          }
        : current,
    );
  }

  function editReview(current: Project, text: string) {
    const checked = verifyReview(text, screenedPapers(current));
    return {
      ...current,
      review: {
        ...checked,
        text,
        invalidNumbers: [...new Set([...(current.review?.invalidNumbers ?? []), ...checked.invalidNumbers])],
        unknownDois: [...new Set([...(current.review?.unknownDois ?? []), ...checked.unknownDois])],
      },
    };
  }

  const selected = project ? screenedPapers(project) : [];
  const paperIndex = new Map(project?.papers.map((paper) => [paper.id, paper]));
  const fallbackReview = project?.stage === 4 && project.status === 'failed';
  const recovered = project?.status === 'running' && !busy;
  const showReview = project?.review || fallbackReview;
  const completedStages = project ? Math.min(project.stage, STAGES.length) : 0;
  const reviewUnsupportedClaims =
    project?.review?.text.trim() ? verifyReview(project.review.text, selected).unsupportedClaims ?? [] : [];

  return (
    <>
      <section className="panel pipeline-home" aria-labelledby="pipeline-title" data-testid="pipeline-panel">
        <div>
          <h2 id="pipeline-title">{t('pipelineTitle')}</h2>
          <p className="help">{t('pipelineSubtitle')}</p>
        </div>
        {projects.length > 0 && (
          <label className="field">
            {t('pipelineHistoryLabel')}
            <select
              value={project?.id ?? ''}
              disabled={busy}
              onChange={(event) => {
                workspace.select(event.target.value || null);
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
              <Button variant="primary" type="submit" disabled={loading || busy || Boolean(storageError)}>
                {t('pipelineBtnStart')}
              </Button>
              <Button
                type="submit"
                value="prepare"
                disabled={loading || busy || Boolean(storageError)}
                data-testid="pipeline-prepare-btn"
              >
                {t('pipelineBtnPrepare')}
              </Button>
              <Button onClick={onImport}>{t('pipelineBtnImportExisting')}</Button>
            </div>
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
          <h2 id="project-title">{project.topic}</h2>
          <div className="pipeline-options">
            <label className="field">
              {t('pipelineModeLabel')}
              <select
                value={project.mode}
                disabled={busy}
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
                disabled={busy}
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
                disabled={busy}
                onChange={(event) =>
                  edit((current) => ({ ...invalidateStages(current, 1), useS2: event.target.checked }))
                }
              />
              {t('pipelineUseS2')}
            </label>
          </div>
          <div className="stage-progress-head">
            <span className="status-line">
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
              return (
                <li key={rawStage} data-status={statusCode}>
                  <span className="stage-step-num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <strong>{stageLabel(index)}</strong>
                  {descKey ? <span className="stage-step-desc">{t(descKey)}</span> : null}
                  <span className="stage-step-state">{statusLabel}</span>
                </li>
              );
            })}
          </ol>
          <p className="status-line" role="status">
            {recovered ? t('pipelineRecoveredNotice') : project.progress}
          </p>
          {project.error && (
            <p className="callout bad" role="alert">
              {project.error}
            </p>
          )}
          <div className="actions">
            {busy ? (
              <Button onClick={workspace.cancel}>{t('pipelineBtnCancel')}</Button>
            ) : (
              project.stage < STAGES.length && (
                <Button variant="primary" disabled={Boolean(storageError)} onClick={resume}>
                  {project.stage === 0 && project.status === 'ready'
                    ? t('pipelineBtnStart')
                    : project.mode === 'step' && project.status === 'ready'
                      ? t('pipelineBtnContinueNext')
                      : t('pipelineBtnResume')}
                </Button>
              )
            )}
            <Button disabled={busy} onClick={onImport}>
              {t('pipelineBtnImport')}
            </Button>
            {project.imports.length > 0 && project.stage > 1 && project.includeImports && (
              <Button disabled={busy} onClick={() => edit((current) => invalidateStages(current, 1))}>
                {t('pipelineBtnRerunImports')}
              </Button>
            )}
          </div>

          {(project.keywords || project.stage === 1) && (
            <details className="stage-output" open={project.stage === 1 && !busy}>
              <summary>{t('pipelineSectionKeywords')}</summary>
              <fieldset className="bare-fields" disabled={busy}>
                {project.keywords && (
                  <div className="stage-grid">
                    {KEYWORD_FIELDS.map(([key, labelKey]) => {
                      const value = project.keywords?.[key] ?? '';
                      return (
                        <label className="field" key={key}>
                          {t(labelKey)}
                          <input
                            value={Array.isArray(value) ? value.join(',') : value}
                            onChange={(event) => editKeyword(key, event.target.value)}
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
                <label className="field">
                  {t('pipelineQueriesLabel')}
                  <textarea
                    value={project.queries.join('\n')}
                    rows={3}
                    onChange={(event) => {
                      const queries = event.target.value.split('\n');
                      edit((current) => ({ ...invalidateStages(current, 1), queries }));
                    }}
                  />
                </label>
                {project.stage <= 1 && project.searchedQueries.length > 0 && (
                  <Button onClick={() => edit((current) => invalidateStages(current, 1))}>
                    {t('pipelineBtnRerunQueries')}
                  </Button>
                )}
              </fieldset>
            </details>
          )}

          {project.papers.length > 0 && (
            <details className="stage-output" open={project.stage === 2 && !busy}>
              <summary>{t('pipelineSectionPapers', { count: project.papers.length })}</summary>
              <p className="help">{t('pipelinePapersHelp')}</p>
              <div className="stage-records">
                {project.papers.map((paper) => (
                  <label className="check" key={paper.id}>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={!project.excluded.includes(paper.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        edit((current) => ({
                          ...invalidateStages(current, 2),
                          excluded: checked
                            ? current.excluded.filter((id) => id !== paper.id)
                            : [...current.excluded, paper.id],
                        }));
                      }}
                    />
                    <span>
                      {paper.title}{' '}
                      <small>
                        {paper.year ?? ''} · {paper.sources.join(' / ')}
                      </small>
                    </span>
                  </label>
                ))}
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

          {!!project.screening.length && (
            <details className="stage-output" open={project.stage === 3 && !busy}>
              <summary>{t('pipelineSectionScreening', { selected: selected.length, limit: SELECT_LIMIT })}</summary>
              <div className="stage-records">
                {project.screening.map((row) => {
                  const paper = paperIndex.get(row.paperId);
                  if (!paper) return null;
                  return (
                    <article className="stage-record" key={row.paperId}>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          disabled={busy || project.stage < 3 || (!row.selected && selected.length >= SELECT_LIMIT)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            edit((current) => ({
                              ...invalidateStages(current, 3),
                              screening: current.screening.map((item) =>
                                item.paperId === row.paperId ? { ...item, selected: checked } : item,
                              ),
                            }));
                          }}
                        />
                        <span>
                          {paper.title}{' '}
                          <small>
                            {paper.year ?? ''} · {row.score}/100
                          </small>
                        </span>
                      </label>
                      <label className="field">
                        {t('pipelineScreeningReason')}
                        <input
                          value={row.reason}
                          disabled={busy}
                          onChange={(event) => {
                            const reason = event.target.value;
                            edit((current) => ({
                              ...current,
                              screening: current.screening.map((item) =>
                                item.paperId === row.paperId ? { ...item, reason } : item,
                              ),
                            }));
                          }}
                        />
                      </label>
                      {paper.doi && (
                        <a href={`https://doi.org/${encodeURI(paper.doi)}`} target="_blank" rel="noreferrer">
                          {paper.doi}
                        </a>
                      )}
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

          {!!Object.keys(project.summaries).length && (
            <details className="stage-output" open={project.stage === 4 && !busy && !fallbackReview}>
              <summary>{t('pipelineSectionSummaries', { count: Object.keys(project.summaries).length })}</summary>
              {selected.flatMap((paper) => {
                const summary = project.summaries[paper.id];
                return summary
                  ? [
                      <details className="stage-record" key={paper.id}>
                        <summary>{paper.title}</summary>
                        {summary.caveat && <p className="help">{summary.caveat}</p>}
                        {SUMMARY_FIELDS.map(([key, labelKey]) => (
                          <label className="field" key={key}>
                            {t(labelKey)}
                            <textarea
                              rows={2}
                              disabled={busy || (summary.noAbstract && (key === 'method' || key === 'findings'))}
                              value={summary[key]}
                              onChange={(event) => {
                                const value = event.target.value;
                                edit((current) => ({
                                  ...invalidateStages(current, 4),
                                  summaries: { ...current.summaries, [paper.id]: { ...summary, [key]: value } },
                                }));
                              }}
                            />
                          </label>
                        ))}
                        <Button onClick={() => onSave(paper, summary)}>{t('pipelineBtnSaveToList')}</Button>
                      </details>,
                    ]
                  : [];
              })}
            </details>
          )}

          {showReview && (
            <div className="stage-output">
              <label className="field">
                {t('pipelineReviewMarkdown')}
                <textarea
                  className="draft-editor"
                  value={project.review?.text ?? ''}
                  rows={14}
                  disabled={busy}
                  onChange={(event) => edit((current) => editReview(current, event.target.value))}
                />
              </label>
              <div className="actions">
                <Button
                  disabled={busy}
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
                <Button disabled={busy} onClick={() => edit((current) => invalidateStages(current, 4))}>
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

          {project.stage >= 5 && (
            <details className="stage-output" open={project.stage === 6 && !busy}>
              <summary>{t('pipelineSectionOa')}</summary>
              <p className="help">{t('pipelineOaHelp')}</p>
              <ul className="oa-list">
                {selected.map((paper) => (
                  <li key={paper.id}>
                    <span>{paper.title}</span>
                    <div className="link-row">
                      {paper.pdfUrl && (
                        <>
                          <a href={paper.pdfUrl} target="_blank" rel="noreferrer">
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
                        <a href={paper.oaUrl} target="_blank" rel="noreferrer">
                          {t('pipelineOaPageLink')}
                        </a>
                      )}
                      <small>{project.oa[paper.id]?.message}</small>
                    </div>
                    <label className="field">
                      {t('pipelinePdfUrlLabel')}
                      <input
                        type="url"
                        disabled={busy}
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
                ))}
              </ul>
              <Button
                disabled={busy}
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

          {project.stage >= 6 && !busy && (
            <div className="stage-output">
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
