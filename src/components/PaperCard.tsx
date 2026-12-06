import { useI18n } from '../i18n';
import type { Paper } from '../types';
import { doiUrl, isLikelyPdfUrl, paperLandingUrl } from '../lib/externalLinks';
import { safeHttpUrl } from '../lib/text';
import { Button } from './Button';

interface PaperCardProps {
  paper: Paper;
  index: number;
  selected: boolean;
  saved: boolean;
  demoMode?: boolean;
  oaLookingUp?: boolean;
  onToggle: (paper: Paper) => void;
  onSummarize: (paper: Paper) => void;
  onSave: (paper: Paper) => void;
  onCopyGbt: (paper: Paper) => void;
  onCopyBib: (paper: Paper) => void;
  onPreviewPdf?: (paper: Paper, url: string) => void;
  onLookupOa?: (paper: Paper) => void;
}

function authorLine(paper: Paper, unknownLabel: string, etAlLabel: string): string {
  const names = paper.authors.map((author) => author.displayName).filter(Boolean);
  if (names.length === 0) return unknownLabel;
  if (names.length <= 6) return names.join(', ');
  return `${names.slice(0, 6).join(', ')} ${etAlLabel}`;
}

export function PaperCard({
  paper,
  index,
  selected,
  saved,
  demoMode = false,
  oaLookingUp = false,
  onToggle,
  onSummarize,
  onSave,
  onCopyGbt,
  onCopyBib,
  onPreviewPdf,
  onLookupOa,
}: PaperCardProps) {
  const { t } = useI18n();
  const pdfUrl = safeHttpUrl(paper.pdfUrl ?? null);
  const oaUrl = safeHttpUrl(paper.oaUrl);
  const landingUrl = paperLandingUrl(paper);
  const previewPdfUrl = pdfUrl ?? (paper.isOpenAccess && isLikelyPdfUrl(oaUrl) ? oaUrl : null);
  const checkboxId = `select-${paper.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  const sourceLabel = (source: Paper['sources'][number]) => {
    if (source === 'openalex') return 'OpenAlex';
    if (source === 'crossref') return 'Crossref';
    if (source === 'semanticscholar') return t('paperBadgeS2');
    return t('paperBadgeImported');
  };

  return (
    <article className={selected ? 'paper selected' : 'paper'} data-testid="paper-card">
      <div className="paper-head">
        <input id={checkboxId} type="checkbox" checked={selected} onChange={() => onToggle(paper)} />
        <div className="paper-main">
          <label htmlFor={checkboxId} className="paper-title">
            <span className="paper-index">{index}.</span> {paper.title}
          </label>
          <p className="meta paper-authors">{authorLine(paper, t('paperUnknownAuthors'), t('paperEtAl'))}</p>
          <p className="meta paper-stats">
            <span className="meta-num">{paper.year ?? t('paperUnknownYear')}</span>
            <span className="meta-dot" aria-hidden="true">·</span>
            <span className="meta-venue">{paper.venue || t('paperUnknownVenue')}</span>
            <span className="meta-dot" aria-hidden="true">·</span>
            <span className="meta-num" data-testid="paper-citations">
              {paper.citations == null
                ? t('paperUnknownCitations')
                : t('paperCitations', { count: paper.citations })}
            </span>
          </p>
          <div className="badges" data-testid="paper-source-badges">
            {paper.sources.map((source) => (
              <span className={`badge source-${source}`} key={source}>
                {sourceLabel(source)}
              </span>
            ))}
            {paper.language === 'zh' ? <span className="badge zh">{t('paperBadgeZh')}</span> : null}
            {paper.isOpenAccess ? <span className="badge oa">{t('paperBadgeOa')}</span> : null}
          </div>
        </div>
      </div>

      {paper.abstract ? (
        <details className="abstract">
          <summary>{t('paperAbstract')}</summary>
          <p>{paper.abstract}</p>
        </details>
      ) : (
        <p className="help paper-no-abstract">{t('paperNoAbstract')}</p>
      )}

      <div className="link-row paper-links" data-testid="paper-links">
        {paper.doi ? (
          <a className="link-pill" href={doiUrl(paper.doi)} target="_blank" rel="noreferrer">
            DOI {paper.doi}
          </a>
        ) : (
          <span className="help">{t('paperNoDoi')}</span>
        )}
        {landingUrl ? (
          <a className="link-pill" href={landingUrl} target="_blank" rel="noreferrer" data-testid="paper-landing-link">
            {t('paperLandingLink')}
          </a>
        ) : null}
        {pdfUrl ? (
          <a className="link-pill is-oa" href={pdfUrl} target="_blank" rel="noreferrer">
            {t('paperOaPdfLink')}
          </a>
        ) : null}
        {oaUrl && oaUrl !== pdfUrl ? (
          <a className="link-pill is-oa" href={oaUrl} target="_blank" rel="noreferrer">
            {pdfUrl ? t('paperOaPageLink') : t('paperOaLink')}
          </a>
        ) : null}
      </div>

      <div className="actions paper-actions">
        <Button variant="primary" onClick={() => onSummarize(paper)}>
          {demoMode ? t('paperBtnDemoSummary') : t('paperBtnSummary')}
        </Button>
        <Button onClick={() => onSave(paper)} disabled={saved} data-testid="save-paper-btn">
          {saved ? t('paperBtnSaved') : t('paperBtnSave')}
        </Button>
        <Button onClick={() => onCopyGbt(paper)}>{t('paperBtnCopyGbt')}</Button>
        <Button onClick={() => onCopyBib(paper)}>{t('paperBtnCopyBib')}</Button>
        {previewPdfUrl && onPreviewPdf ? (
          <Button
            onClick={() => onPreviewPdf(paper, previewPdfUrl)}
            data-testid="preview-oa-pdf-btn"
          >
            {t('paperBtnPreviewPdf')}
          </Button>
        ) : null}
        {!demoMode && paper.doi && !pdfUrl && onLookupOa ? (
          <Button
            onClick={() => onLookupOa(paper)}
            disabled={oaLookingUp}
            data-testid="lookup-unpaywall-btn"
          >
            {oaLookingUp ? t('paperOaSearching') : t('paperBtnFindOa')}
          </Button>
        ) : null}
      </div>
    </article>
  );
}
