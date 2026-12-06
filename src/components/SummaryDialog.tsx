import { useState } from 'react';
import { useI18n } from '../i18n';
import type { DeepNote, Paper, PaperSummary } from '../types';
import { Button } from './Button';
import { Dialog } from './Dialog';

interface SummaryDialogProps {
  paper: Paper;
  summary: PaperSummary | null;
  deepNote?: DeepNote | null;
  loading: boolean;
  deepLoading?: boolean;
  error: string | null;
  deepError?: string | null;
  demoMode?: boolean;
  onClose: () => void;
  onRetry: () => void;
  onDeepen?: (oaText?: string) => void;
  onSave: () => void;
  saved: boolean;
}

export function SummaryDialog({
  paper,
  summary,
  deepNote = null,
  loading,
  deepLoading = false,
  error,
  deepError = null,
  demoMode = false,
  onClose,
  onRetry,
  onDeepen,
  onSave,
  saved,
}: SummaryDialogProps) {
  const { t } = useI18n();
  const [oaExcerpt, setOaExcerpt] = useState('');

  const evidenceLabel =
    deepNote?.evidenceSource === 'abstract+oa'
      ? t('pipelineDeepSourceOa')
      : deepNote?.evidenceSource === 'title-only'
        ? t('pipelineDeepSourceTitle')
        : t('pipelineDeepSourceAbstract');

  return (
    <Dialog title={demoMode ? t('summaryDialogDemoTitle') : t('summaryDialogTitle')} onClose={onClose}>
      <p className="paper-title">{paper.title}</p>
      <p className="help">{t('summaryHelp')}</p>
      {loading ? (
        <p className="callout" role="status" aria-live="polite">
          {t('summaryLoading')}
        </p>
      ) : null}
      {error ? (
        <p className="callout bad" role="alert">
          {error}
        </p>
      ) : null}
      {summary?.caveat ? <p className="callout warn">{summary.caveat}</p> : null}
      {summary ? (
        <dl className="summary">
          <dt>{t('summaryQuestion')}</dt>
          <dd>{summary.question}</dd>
          <dt>{t('summaryMethod')}</dt>
          <dd>{summary.method}</dd>
          <dt>{t('summaryFindings')}</dt>
          <dd>{summary.findings}</dd>
          {summary.limitations ? (
            <>
              <dt>{t('summaryLimitations')}</dt>
              <dd>{summary.limitations}</dd>
            </>
          ) : null}
          <dt>{t('summaryRelevance')}</dt>
          <dd>{summary.relevance}</dd>
        </dl>
      ) : null}

      {!demoMode && onDeepen ? (
        <div className="deep-panel">
          <details>
            <summary className="help">{t('pipelineDeepOaPasteLabel')}</summary>
            <textarea
              rows={3}
              value={oaExcerpt}
              placeholder={t('pipelineDeepOaPastePlaceholder')}
              onChange={(event) => setOaExcerpt(event.target.value)}
            />
          </details>
          {deepLoading ? (
            <p className="callout" role="status" aria-live="polite">
              {t('pipelineDeepening')}
            </p>
          ) : null}
          {deepError ? (
            <p className="callout bad" role="alert">
              {deepError}
            </p>
          ) : null}
          {deepNote ? (
            <div className="deep-note-card" data-testid="summary-deep-note">
              <div className="keyword-head">
                <h4>{t('pipelineDeepNoteTitle')}</h4>
                <span className="badge oa">{evidenceLabel}</span>
              </div>
              {deepNote.caveat ? <p className="help">{deepNote.caveat}</p> : null}
              <dl className="summary">
                <dt>{t('summaryQuestion')}</dt>
                <dd>{deepNote.question}</dd>
                <dt>{t('summaryMethod')}</dt>
                <dd>{deepNote.method}</dd>
                <dt>{t('summaryFindings')}</dt>
                <dd>{deepNote.findings}</dd>
                <dt>{t('summaryLimitations')}</dt>
                <dd>{deepNote.limitations}</dd>
                <dt>{t('summaryRelevance')}</dt>
                <dd>{deepNote.relevance}</dd>
              </dl>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="actions">
        {!demoMode ? (
          <Button onClick={onRetry} disabled={loading}>
            {t('summaryBtnRetry')}
          </Button>
        ) : null}
        {!demoMode && onDeepen ? (
          <Button onClick={() => onDeepen(oaExcerpt)} disabled={deepLoading || loading} data-testid="summary-deepen-btn">
            {deepLoading ? t('pipelineDeepening') : t('summaryBtnDeepen')}
          </Button>
        ) : null}
        <Button variant="primary" onClick={onSave} disabled={saved}>
          {saved ? t('summaryBtnSaved') : t('summaryBtnSave')}
        </Button>
      </div>
    </Dialog>
  );
}
