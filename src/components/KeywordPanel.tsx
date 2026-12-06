import { useI18n } from '../i18n';
import { copyText } from '../lib/download';
import { cnkiSearchUrl, googleScholarSearchUrl } from '../lib/externalLinks';
import type { KeywordSuggestion } from '../types';
import { Button } from './Button';

interface KeywordPanelProps {
  suggestion: KeywordSuggestion;
  stale: boolean;
  model: string;
  demoMode?: boolean;
  onUse: (value: string) => void;
  onNotice: (message: string) => void;
}

export function KeywordPanel({ suggestion, stale, model, demoMode = false, onUse, onNotice }: KeywordPanelProps) {
  const { t } = useI18n();

  async function copy(value: string, label: string) {
    if (!value) return;
    try {
      await copyText(value);
      onNotice(t('toastCopiedLabel', { label }));
    } catch {
      onNotice(t('errCopyFailed'));
    }
  }

  const scholarQuery = suggestion.suggestedQuery || suggestion.englishKeywords.slice(0, 4).join(' ');
  const cnkiQuery = suggestion.chineseKeywords.slice(0, 4).join(' ') || suggestion.suggestedQuery;

  return (
    <div className="keywords">
      <div className="keyword-head">
        <div className="keyword-title-row">
          <h3>{t('keywordsTitle')}</h3>
          {demoMode ? <span className="badge demo">{t('keywordsDemoTag')}</span> : null}
        </div>
        <p className="help">{demoMode ? t('keywordsDemoMeta') : t('keywordsMeta', { model })}</p>
      </div>
      {stale ? <p className="callout warn">{t('keywordsStale')}</p> : null}
      <div className="keyword-grid">
        <KeywordGroup
          title={t('keywordsEnTitle')}
          emptyText={t('keywordsEmptyGroup')}
          words={suggestion.englishKeywords}
          onUse={onUse}
        />
        <KeywordGroup
          title={t('keywordsZhTitle')}
          emptyText={t('keywordsEmptyGroup')}
          words={suggestion.chineseKeywords}
          onUse={onUse}
        />
      </div>
      <QueryBlock
        label={t('keywordsBoolEn')}
        copyLabel={t('btnCopy')}
        emptyLabel={t('emptyParen')}
        value={suggestion.booleanQueryEn}
        onCopy={() => void copy(suggestion.booleanQueryEn, t('keywordsBoolEnShort'))}
      />
      <QueryBlock
        label={t('keywordsBoolZh')}
        copyLabel={t('btnCopy')}
        emptyLabel={t('emptyParen')}
        value={suggestion.booleanQueryZh}
        onCopy={() => void copy(suggestion.booleanQueryZh, t('keywordsBoolZhShort'))}
      />
      <div className="actions">
        <Button variant="primary" onClick={() => onUse(suggestion.suggestedQuery)} disabled={!suggestion.suggestedQuery}>
          {t('keywordsUseSuggested')}
        </Button>
        <a
          className="btn ghost"
          href={googleScholarSearchUrl(scholarQuery)}
          target="_blank"
          rel="noreferrer"
          data-testid="keyword-open-scholar"
        >
          {t('btnOpenGoogleScholar')}
        </a>
        <a
          className="btn ghost"
          href={cnkiSearchUrl(cnkiQuery)}
          target="_blank"
          rel="noreferrer"
          data-testid="keyword-open-cnki"
        >
          {t('btnOpenCnki')}
        </a>
      </div>
      <p className="help external-note">{t('externalSearchNote')}</p>
    </div>
  );
}

function KeywordGroup({
  title,
  emptyText,
  words,
  onUse,
}: {
  title: string;
  emptyText: string;
  words: string[];
  onUse: (value: string) => void;
}) {
  return (
    <div>
      <h4>{title}</h4>
      {words.length === 0 ? <p className="help">{emptyText}</p> : null}
      <div className="chips">
        {words.map((word, index) => (
          <button key={`${word}-${index}`} type="button" className="chip" onClick={() => onUse(word)}>
            {word}
          </button>
        ))}
      </div>
    </div>
  );
}

function QueryBlock({
  label,
  copyLabel,
  emptyLabel,
  value,
  onCopy,
}: {
  label: string;
  copyLabel: string;
  emptyLabel: string;
  value: string;
  onCopy: () => void;
}) {
  return (
    <div className="keyword-block">
      <div className="keyword-head">
        <h4>{label}</h4>
        <Button onClick={onCopy} disabled={!value}>
          {copyLabel}
        </Button>
      </div>
      <p className="mono-box">{value || emptyLabel}</p>
    </div>
  );
}
