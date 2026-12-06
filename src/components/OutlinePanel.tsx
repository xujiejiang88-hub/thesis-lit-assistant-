import { useI18n } from '../i18n';
import { hasValidCitation, outlineToPlainText, type LiteratureOutline } from '../lib/citations';
import { copyText } from '../lib/download';
import { formatGbt7714, formatGbtList } from '../lib/gbt7714';
import type { Paper } from '../types';
import { Button } from './Button';

interface OutlinePanelProps {
  selected: Paper[];
  pageCount: number;
  outline: LiteratureOutline | null;
  outlinePapers: Paper[];
  stale: boolean;
  loading: boolean;
  error: string | null;
  demoMode?: boolean;
  onGenerateSelected: () => void;
  onGeneratePage: () => void;
  onClearSelection: () => void;
  onExportGbt: () => void;
  onExportBib: () => void;
  onCopyGbt: () => void;
  onCopyBib: () => void;
  onSaveSelected: () => void;
  onNotice: (message: string) => void;
}

export function OutlinePanel({
  selected,
  pageCount,
  outline,
  outlinePapers,
  stale,
  loading,
  error,
  demoMode = false,
  onGenerateSelected,
  onGeneratePage,
  onClearSelection,
  onExportGbt,
  onExportBib,
  onCopyGbt,
  onCopyBib,
  onSaveSelected,
  onNotice,
}: OutlinePanelProps) {
  const { t } = useI18n();
  const exportLabel =
    selected.length > 0
      ? t('outlineExportSelected', { count: selected.length })
      : pageCount > 0
        ? t('outlineExportPage')
        : t('outlineExportNone');

  async function copyOutline() {
    if (!outline) return;
    try {
      await copyText(outlineToPlainText(outline, formatGbtList(outlinePapers)));
      onNotice(t('toastCopiedOutline'));
    } catch {
      onNotice(t('errCopyFailed'));
    }
  }

  return (
    <aside className="side panel" aria-label={t('outlineAsideLabel')}>
      <p className="panel-kicker">{t('outlineKicker')}</p>
      <h2>
        {selected.length > 0
          ? t('outlineSelectedHeading', { count: selected.length })
          : t('outlineUnselectedHeading')}
      </h2>
      <p className="help">{t('outlineHelp')}</p>
      {selected.length > 0 ? (
        <ol className="pick-list">
          {selected.slice(0, 8).map((paper) => (
            <li key={paper.id}>{paper.title}</li>
          ))}
        </ol>
      ) : null}
      {selected.length > 8 ? <p className="help">{t('outlineMoreSelected', { count: selected.length - 8 })}</p> : null}
      <div className="actions stack">
        <Button variant="primary" onClick={onGenerateSelected} disabled={selected.length === 0 || loading}>
          {loading ? t('outlineBtnGenLoading') : t('outlineBtnGenSelected')}
        </Button>
        <Button onClick={onGeneratePage} disabled={pageCount === 0 || loading}>
          {t('outlineBtnGenPage')}
        </Button>
        <Button onClick={onSaveSelected} disabled={selected.length === 0}>
          {t('outlineBtnSaveSelected')}
        </Button>
        <Button onClick={onClearSelection} disabled={selected.length === 0}>
          {t('outlineBtnClear')}
        </Button>
      </div>
      <div className="actions">
        <Button onClick={onCopyGbt} disabled={selected.length === 0 && pageCount === 0}>
          {t('outlineBtnCopyGbt', { label: exportLabel })}
        </Button>
        <Button onClick={onCopyBib} disabled={selected.length === 0 && pageCount === 0}>
          {t('outlineBtnCopyBib')}
        </Button>
        <Button onClick={onExportGbt} disabled={selected.length === 0 && pageCount === 0} data-testid="export-gbt-txt">
          {t('outlineBtnDownloadTxt')}
        </Button>
        <Button onClick={onExportBib} disabled={selected.length === 0 && pageCount === 0}>
          {t('outlineBtnDownloadBib')}
        </Button>
      </div>
      {error ? (
        <p className="callout bad" role="alert">
          {error}
        </p>
      ) : null}
      {stale ? <p className="callout warn">{t('outlineStale')}</p> : null}
      {outline ? (
        <div className="outline" data-testid="outline-content">
          <div className="keyword-title-row">
            <h3>{outline.title}</h3>
            {demoMode ? <span className="badge demo">{t('keywordsDemoTag')}</span> : null}
          </div>
          {outline.usedFallbackText ? <p className="callout warn">{t('outlineFallbackWarn')}</p> : null}
          {outline.invalidNumbers.length > 0 ? (
            <p className="callout warn" role="status">
              {t('outlineInvalidNumsWarn', { nums: outline.invalidNumbers.map((num) => `[${num}]`).join(', ') })}
            </p>
          ) : null}
          {outline.unknownDois.length > 0 ? (
            <p className="callout warn" role="status">
              {t('outlineUnknownDoiWarn', { dois: outline.unknownDois.join(', ') })}
            </p>
          ) : null}
          {outline.sections.some((section) =>
            section.bullets.some((bullet) => !hasValidCitation(bullet, outlinePapers.length)),
          ) ? (
            <p className="callout warn" role="status" data-testid="outline-unsupported-warn">
              {t('outlineUnsupportedWarn', {
                count: outline.sections.reduce(
                  (acc, section) =>
                    acc + section.bullets.filter((bullet) => !hasValidCitation(bullet, outlinePapers.length)).length,
                  0,
                ),
              })}
            </p>
          ) : null}
          {outline.sections.map((section, index) => (
            <section key={`${section.heading}-${index}`}>
              <h4>{section.heading}</h4>
              <ul>
                {section.bullets.map((bullet, bulletIndex) => {
                  const supported = hasValidCitation(bullet, outlinePapers.length);
                  return (
                    <li key={`${bulletIndex}-${bullet.slice(0, 24)}`}>
                      {bullet}{' '}
                      {!supported ? (
                        <span className="badge unsupported" data-testid="outline-unsupported-badge">
                          {t('outlineUnsupportedBadge')}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <div className="actions">
            <Button onClick={() => void copyOutline()}>{t('outlineBtnCopy')}</Button>
          </div>
          <h4>{t('outlineRefsHeading')}</h4>
          <ol className="ref-list">
            {outlinePapers.map((paper) => (
              <li key={paper.id}>{formatGbt7714(paper)}</li>
            ))}
          </ol>
        </div>
      ) : null}
    </aside>
  );
}
