import { useState } from 'react';
import type { useProjects } from '../hooks/useProjects';
import { useI18n } from '../i18n';
import { quotableFromReads } from '../lib/deepRead';
import { matchResults } from '../lib/matcher';
import { projectReferences } from '../lib/pipelineModel';
import type { LlmConfig } from '../lib/providers';
import { loadMaterial } from '../lib/resultFiles';
import { claimCitation, cleanResultsText, summarizeEvidenceGate, type ResultMaterial } from '../lib/resultsModel';
import { safeHttpUrl } from '../lib/text';
import { Button } from './Button';
import { ProjectExports } from './ProjectExports';

interface Props {
  workspace: ReturnType<typeof useProjects>;
  config: LlmConfig;
  email: string;
  onProject: () => void;
  onSettings: () => void;
}

export function ResultsView({ workspace, config, email, onProject, onSettings }: Props) {
  const { t } = useI18n();
  const { project, busy, edit, execute } = workspace;
  const [progress, setProgress] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  if (!project) {
    return (
      <section className="panel" data-testid="results-empty-panel">
        <h2>{t('resultsViewTitle')}</h2>
        <p className="help">{t('resultsViewEmptyBody')}</p>
        <div className="actions">
          <Button variant="primary" onClick={onProject}>
            {t('resultsViewBtnOpenPipeline')}
          </Button>
        </div>
      </section>
    );
  }

  const references = projectReferences(project);
  const vision = config.vision && config.provider !== 'bridge';
  const hasDraft = Boolean(project.results);

  async function addFiles(files: File[]) {
    setLoading(true);
    setNotice('');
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
    edit((current) => ({ ...current, materials: [...current.materials, ...items] }));
    setNotice(errors.join('\n'));
    setLoading(false);
  }

  async function run() {
    if (!config.apiKey.trim()) {
      setNotice(t('resultsViewNeedBackend'));
      onSettings();
      return;
    }
    setNotice('');
    setProgress('');
    await execute(async (current, signal, save) => {
      const output = await matchResults(current, config, email, signal, setProgress);
      signal.throwIfAborted();
      await save({ ...current, ...output });
      setNotice(t('resultsViewSavedNotice'));
    });
  }

  return (
    <>
      <section className="panel pipeline-details" aria-labelledby="materials-title" data-testid="results-materials-panel">
        <div>
          <h2 id="materials-title">{t('resultsViewTitle')}</h2>
          <p className="help">{project.topic}</p>
        </div>
        <p className="help">{t('resultsViewHelp')}</p>
        <label className="field">
          {t('resultsViewFileLabel')}
          <input
            type="file"
            multiple
            accept=".csv,.xlsx,.docx,.md,.txt,image/png,image/jpeg,image/webp,image/gif"
            disabled={busy || loading}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length) void addFiles(files);
            }}
          />
        </label>
        <div className="actions">
          <Button
            disabled={busy || loading}
            onClick={() =>
              edit((current) => ({
                ...current,
                materials: [
                  ...current.materials,
                  { id: crypto.randomUUID(), name: t('resultsViewNoteDefaultName'), text: '' },
                ],
              }))
            }
          >
            {t('resultsViewBtnAddNote')}
          </Button>
        </div>
        {loading && <p role="status">{t('resultsViewReadingFiles')}</p>}
        {project.materials.map((item) => (
          <article key={item.id} className="stage-record">
            <h3>{item.name}</h3>
            {item.warning && <p className="callout warn">{item.warning}</p>}
            {item.image && <img className="figure-preview" src={item.image} alt={item.text || item.name} />}
            <label className="field">
              {item.image
                ? vision
                  ? t('resultsViewCaptionOptional')
                  : t('resultsViewCaptionRequired')
                : t('resultsViewMaterialText')}
              <textarea
                value={item.text}
                rows={item.image ? 2 : 4}
                disabled={busy || loading}
                onChange={(event) => {
                  const text = event.target.value;
                  edit((current) => ({
                    ...current,
                    materials: current.materials.map((other) => (other.id === item.id ? { ...other, text } : other)),
                  }));
                }}
              />
            </label>
            <Button
              disabled={busy || loading}
              onClick={() =>
                edit((current) => ({
                  ...current,
                  materials: current.materials.filter((other) => other.id !== item.id),
                }))
              }
            >
              {t('resultsViewBtnRemove')}
            </Button>
          </article>
        ))}
        <div className="actions">
          <Button
            variant="primary"
            disabled={busy || loading || !project.materials.some((item) => item.image || item.text.trim())}
            onClick={() => void run()}
          >
            {hasDraft ? t('resultsViewBtnRematch') : t('resultsViewBtnMatch')}
          </Button>
          {busy && <Button onClick={workspace.cancel}>{t('pipelineBtnCancel')}</Button>}
        </div>
        {busy && progress && <p role="status">{progress}</p>}
        {notice && (
          <p className="callout pre-lines" role="status">
            {notice}
          </p>
        )}
        {(workspace.workError || workspace.storageError) && (
          <p className="callout bad" role="alert">
            {workspace.workError || workspace.storageError}
          </p>
        )}
      </section>
      {project.results && (
        <section className="panel pipeline-details" aria-labelledby="results-draft-title">
          <h2 id="results-draft-title">{t('resultsViewDraftTitle')}</h2>
          <div className="stage-grid">
            <div>
              <h3>{t('resultsViewKeyFindings')}</h3>
              <ul>
                {project.results.findings.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
            {!!project.results.tables.length && (
              <div>
                <h3>{t('resultsViewTableSummary')}</h3>
                <ul>
                  {project.results.tables.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <label className="field">
            {t('resultsViewBodyLabel')}
            <textarea
              disabled={busy}
              rows={7}
              value={project.results.results.join('\n\n')}
              onChange={(event) => {
                const results = event.target.value.split('\n\n');
                edit((current) => (current.results ? { ...current, results: { ...current.results, results } } : current));
              }}
            />
          </label>
          <h3>{t('resultsViewDiscussionTitle')}</h3>
          {(() => {
            const gate = summarizeEvidenceGate(project.results.claims, references, quotableFromReads(project.deepReads));
            return (
              <p
                className={gate.supported === gate.total ? 'callout ok' : 'callout warn'}
                data-testid="results-evidence-gate-summary"
              >
                {t('resultsGateSummary', {
                  supported: gate.supported,
                  total: gate.total,
                  unsupported: gate.unsupported + gate.contrastedOnly,
                })}
              </p>
            );
          })()}
          {project.results.claims.map((claim, index) => {
            const citation = claimCitation(claim, references, quotableFromReads(project.deepReads));
            const badgeClass = citation.supported ? 'badge oa' : 'badge unsupported';
            const badgeLabel = citation.supported
              ? t('claimSupportedBadge')
              : citation.gateStatus === 'contrasted'
                ? t('claimContrastedOnlyBadge')
                : t('claimUnsupportedBadge');
            return (
              <article className="stage-record" key={index}>
                <div className="claim-header-row">
                  <h4>{claim.statement}</h4>
                  <span
                    className={badgeClass}
                    data-testid={citation.supported ? 'supported-claim-badge' : 'unsupported-claim-badge'}
                  >
                    {badgeLabel}
                  </span>
                </div>
                <p className="pre-lines">{cleanResultsText(claim.paragraph)}</p>
                <p className={citation.supported ? 'callout' : 'callout warn'}>
                  {citation.placement}
                </p>
                {citation.matches.map((match) => {
                  const paper = references[match.number - 1];
                  const relationClass = match.relation === 'supports' ? 'badge oa' : 'badge demo';
                  const relationLabel =
                    match.relation === 'supports' ? t('resultsRelationSupports') : t('resultsRelationContradicts');
                  const pdfLink = safeHttpUrl(paper?.pdfUrl ?? null);
                  const oaLink = safeHttpUrl(paper?.oaUrl ?? null);
                  return (
                    <details key={match.paperId}>
                      <summary className="evidence-summary">
                        <span>
                          [{match.number}] {paper?.title}
                        </span>
                        <span className={relationClass}>{relationLabel}</span>
                      </summary>
                      <blockquote>{match.quote}</blockquote>
                      <p className="help">{match.reason}</p>
                      <div className="link-row">
                        {paper?.doi && (
                          <a href={`https://doi.org/${encodeURI(paper.doi)}`} target="_blank" rel="noreferrer">
                            DOI {paper.doi}
                          </a>
                        )}
                        {pdfLink && (
                          <a href={pdfLink} target="_blank" rel="noreferrer">
                            {t('paperOaPdfLink')}
                          </a>
                        )}
                        {oaLink && oaLink !== pdfLink && (
                          <a href={oaLink} target="_blank" rel="noreferrer">
                            {t('paperOaPageLink')}
                          </a>
                        )}
                      </div>
                    </details>
                  );
                })}
              </article>
            );
          })}
          {!!project.results.warnings.length && (
            <details className="callout warn">
              <summary>{t('resultsViewExtraWarnings')}</summary>
              {project.results.warnings.map((warning, index) => (
                <p key={index}>{warning}</p>
              ))}
            </details>
          )}
          <ProjectExports project={project} resultsOnly />
        </section>
      )}
    </>
  );
}
