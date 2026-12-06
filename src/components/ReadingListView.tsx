import { useState, type ChangeEvent } from 'react';
import { useI18n, type Locale } from '../i18n';
import { formatBibTeXList } from '../lib/bibtex';
import { copyText, downloadText } from '../lib/download';
import { formatGbt7714, formatGbtList } from '../lib/gbt7714';
import type { ParsedReadingList, ReadingItem } from '../lib/readingList';
import { formatRis } from '../lib/ris';
import { splitTags } from '../lib/text';
import { Button } from './Button';

interface ReadingListViewProps {
  items: ReadingItem[];
  storageError: string | null;
  onUpdate: (id: string, patch: Partial<Pick<ReadingItem, 'notes' | 'tags'>>) => void;
  onRemove: (id: string) => void;
  onImport: (raw: unknown) => ParsedReadingList;
  onExportJson: () => string;
  onNotice: (message: string) => void;
}

export function ReadingListView({
  items,
  storageError,
  onUpdate,
  onRemove,
  onImport,
  onExportJson,
  onNotice,
}: ReadingListViewProps) {
  const { t, locale } = useI18n();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const papers = items.map((item) => item.paper);

  async function copyAll(kind: 'gbt' | 'bib') {
    const text = kind === 'gbt' ? formatGbtList(papers) : formatBibTeXList(papers);
    try {
      await copyText(text);
      onNotice(kind === 'gbt' ? t('toastCopiedGbt') : t('toastCopiedBib'));
    } catch {
      onNotice(t('errCopyFailed'));
    }
  }

  function download(kind: 'gbt' | 'bib' | 'json') {
    if (kind === 'json') {
      downloadText('reading-list.json', onExportJson(), 'application/json;charset=utf-8');
      onNotice(t('toastDownloadedJson'));
      return;
    }
    if (kind === 'gbt') {
      downloadText('gbt7714-references.txt', formatGbtList(papers), 'text/plain;charset=utf-8');
      onNotice(t('toastDownloadedGbt'));
      return;
    }
    downloadText('references.bib', formatBibTeXList(papers), 'application/x-bibtex;charset=utf-8');
    onNotice(t('toastDownloadedBib'));
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      onNotice(t('libraryImportTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = onImport(JSON.parse(String(reader.result)));
        onNotice(t('libraryImportSuccess', { imported: parsed.items.length, rejected: parsed.rejected }));
      } catch {
        onNotice(t('libraryImportInvalid'));
      }
    };
    reader.readAsText(file);
  }

  return (
    <section className="panel library" aria-labelledby="library-title">
      <div className="keyword-head">
        <div>
          <p className="panel-kicker">{t('libraryKicker')}</p>
          <h2 id="library-title">{t('libraryTitle', { count: items.length })}</h2>
        </div>
        <div className="actions">
          <Button onClick={() => void copyAll('gbt')} disabled={items.length === 0}>
            {t('libraryBtnCopyGbt')}
          </Button>
          <Button onClick={() => void copyAll('bib')} disabled={items.length === 0}>
            {t('libraryBtnCopyBib')}
          </Button>
          <Button onClick={() => download('gbt')} disabled={items.length === 0} data-testid="library-export-gbt">
            {t('libraryBtnDownloadTxt')}
          </Button>
          <Button onClick={() => download('bib')} disabled={items.length === 0}>
            {t('libraryBtnDownloadBib')}
          </Button>
          <Button onClick={() => downloadText('references.ris', formatRis(papers), 'text/plain;charset=utf-8')} disabled={!papers.length}>
            {t('libraryBtnDownloadRis')}
          </Button>
          <Button onClick={() => download('json')} disabled={items.length === 0}>
            {t('libraryBtnExportJson')}
          </Button>
          <label className="btn ghost">
            {t('libraryBtnImportJson')}
            <input className="sr-only" type="file" accept="application/json,.json" onChange={onFile} />
          </label>
        </div>
      </div>
      <p className="help">{t('libraryHelp')}</p>
      {storageError ? (
        <p className="callout bad" role="alert">
          {storageError}
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="empty">
          <p>{t('libraryEmptyTitle')}</p>
          <p className="help">{t('libraryEmptyBody')}</p>
        </div>
      ) : null}
      <div className="library-list">
        {items.map((item, index) => (
          <article key={item.id} className="paper" data-testid="library-item">
            <h3 className="paper-title">
              {index + 1}. {item.paper.title}
            </h3>
            <p className="meta">
              <span>{item.paper.year ?? t('paperUnknownYear')}</span>
              <span>{item.paper.venue || t('paperUnknownVenue')}</span>
              <span>{formatWhen(item.addedAt, locale, t('libraryUnknownDate'))}</span>
            </p>
            <p className="doi">{formatGbt7714(item.paper)}</p>
            {item.summary ? (
              <details className="abstract">
                <summary>
                  {t('librarySavedSummary')}
                  {item.summary.noAbstract ? t('libraryNoAbstractSuffix') : ''}
                </summary>
                {item.summary.caveat ? <p className="callout warn">{item.summary.caveat}</p> : null}
                <p>
                  {t('summaryQuestion')}：{item.summary.question}
                </p>
                <p>
                  {t('summaryMethod')}：{item.summary.method}
                </p>
                <p>
                  {t('summaryFindings')}：{item.summary.findings}
                </p>
                <p>
                  {t('summaryRelevance')}：{item.summary.relevance}
                </p>
              </details>
            ) : null}
            <div className="field">
              <label htmlFor={`tags-${item.id}`}>{t('libraryTagsLabel')}</label>
              <TagField
                id={`tags-${item.id}`}
                tags={item.tags}
                placeholder={t('libraryTagsPlaceholder')}
                onCommit={(tags) => onUpdate(item.id, { tags })}
              />
            </div>
            <div className="field">
              <label htmlFor={`notes-${item.id}`}>{t('libraryNotesLabel')}</label>
              <textarea
                id={`notes-${item.id}`}
                rows={3}
                value={item.notes}
                onChange={(event) => onUpdate(item.id, { notes: event.target.value })}
              />
            </div>
            <div className="actions">
              {pendingId === item.id ? (
                <>
                  <Button
                    variant="danger"
                    data-testid="confirm-remove-btn"
                    onClick={() => {
                      onRemove(item.id);
                      setPendingId(null);
                    }}
                  >
                    {t('libraryBtnConfirmRemove')}
                  </Button>
                  <Button onClick={() => setPendingId(null)}>{t('libraryBtnCancel')}</Button>
                </>
              ) : (
                <Button data-testid="remove-item-btn" onClick={() => setPendingId(item.id)}>
                  {t('libraryBtnRemove')}
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function TagField({
  id,
  tags,
  placeholder,
  onCommit,
}: {
  id: string;
  tags: string[];
  placeholder: string;
  onCommit: (tags: string[]) => void;
}) {
  const [text, setText] = useState(tags.join(', '));
  return (
    <input
      id={id}
      value={text}
      placeholder={placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onCommit(splitTags(text))}
    />
  );
}

function formatWhen(iso: string, locale: Locale, fallback: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
