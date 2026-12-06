import { useI18n } from '../i18n';
import type { Paper } from '../types';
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

function doiHref(doi: string): string {
  return `https://doi.org/${encodeURI(doi)}`;
}

function isLikelyPdfUrl(url: string | null): boolean {
  if (!url) return false;
  return /\.pdf(?:$|[?#])/i.test(url) || /\/pdf\b/i.test(url);
}

const SOURCE_LABEL = {
  openalex: 'OpenAlex',
  crossref: 'Crossref',
  semanticscholar: 'Semantic Scholar',
} as const;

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
  const previewPdfUrl = pdfUrl ?? (paper.isOpenAccess && isLikelyPdfUrl(oaUrl) ? oaUrl : null);
  const checkboxId = `select-${paper.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  return (
    <article className={selected ? 'paper selected' : 'paper'} data-testid="paper-card">
      <div className="paper-head">
        <input id={checkboxId} type="checkbox" checked={selected} onChange={() => onToggle(paper)} />
        <div>
          <label htmlFor={checkboxId} className="paper-title">
            {index}. {paper.title}
          </label>
          <p className="meta">{authorLine(paper, t('paperUnknownAuthors'), t('paperEtAl'))}</p>
          <p className="meta">
            <span>{paper.year ?? t('paperUnknownYear')}</span>
            <span>{paper.venue || t('paperUnknownVenue')}</span>
            <span>
              {paper.citations == null
                ? t('paperUnknownCitations')
                : t('paperCitations', { count: paper.citations })}
            </span>
          </p>
          <div className="badges">
            {paper.sources.map((source) => (
              <span className="badge" key={source}>
                {source === 'imported' ? t('paperBadgeImported') : SOURCE_LABEL[source]}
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
        <p className="help">{t('paperNoAbstract')}</p>
      )}
      <div className="link-row">
        {paper.doi ? (
          <a href={doiHref(paper.doi)} target="_blank" rel="noreferrer">
            DOI {paper.doi}
          </a>
        ) : (
          <span className="help">{t('paperNoDoi')}</span>
        )}
        {pdfUrl ? (
          <a href={pdfUrl} target="_blank" rel="noreferrer">
            {t('paperOaPdfLink')}
          </a>
        ) : null}
        {oaUrl && oaUrl !== pdfUrl ? (
          <a href={oaUrl} target="_blank" rel="noreferrer">
            {pdfUrl ? t('paperOaPageLink') : t('paperOaLink')}
          </a>
        ) : null}
      </div>
      <div className="actions">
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
