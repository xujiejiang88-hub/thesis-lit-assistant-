import { useI18n } from '../i18n';
import type { Paper, PaperSummary } from '../types';
import { Button } from './Button';
import { Dialog } from './Dialog';

interface SummaryDialogProps {
  paper: Paper;
  summary: PaperSummary | null;
  loading: boolean;
  error: string | null;
  demoMode?: boolean;
  onClose: () => void;
  onRetry: () => void;
  onSave: () => void;
  saved: boolean;
}

export function SummaryDialog({
  paper,
  summary,
  loading,
  error,
  demoMode = false,
  onClose,
  onRetry,
  onSave,
  saved,
}: SummaryDialogProps) {
  const { t } = useI18n();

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
          <dt>{t('summaryRelevance')}</dt>
          <dd>{summary.relevance}</dd>
        </dl>
      ) : null}
      <div className="actions">
        {!demoMode ? (
          <Button onClick={onRetry} disabled={loading}>
            {t('summaryBtnRetry')}
          </Button>
        ) : null}
        <Button variant="primary" onClick={onSave} disabled={saved}>
          {saved ? t('summaryBtnSaved') : t('summaryBtnSave')}
        </Button>
      </div>
    </Dialog>
  );
}
