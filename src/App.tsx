import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from './components/Button';
import { DemoBanner } from './components/DemoBanner';
import { KeywordPanel } from './components/KeywordPanel';
import { LanguageToggle } from './components/LanguageToggle';
import { LocalFirstHero } from './components/LocalFirstHero';
import { Mark } from './components/Mark';
import { OutlinePanel } from './components/OutlinePanel';
import { PaperCard } from './components/PaperCard';
import { ReadingListView } from './components/ReadingListView';
import { SettingsDialog } from './components/SettingsDialog';
import { SummaryDialog } from './components/SummaryDialog';
import { ThemeToggle } from './components/ThemeToggle';
import { getDemoBundle, getDemoSummary } from './demo';
import { useReadingList, useSettings } from './hooks/useWorkspace';
import { useI18n } from './i18n';
import { formatBibTeX, formatBibTeXList } from './lib/bibtex';
import type { LiteratureOutline } from './lib/citations';
import { copyText, downloadText } from './lib/download';
import { formatGbt7714, formatGbtList } from './lib/gbt7714';
import { draftOutline, suggestKeywords, summarizePaper } from './lib/grok';
import { searchPapers } from './lib/search';
import { isEmail } from './lib/text';
import type { KeywordSuggestion, Paper, PaperSummary, SortKey, SourceId } from './types';

const EXAMPLES = [
  'CO2 电催化还原 铜基催化剂',
  '锂离子电池正极材料改性',
  'CO2 capture by amine absorption',
  '渗透汽化膜有机溶剂脱水',
  '微通道反应器连续流合成',
];

const PER_PAGE = 12;
const THIS_YEAR = new Date().getFullYear();

interface OutlinePack {
  outline: LiteratureOutline;
  papers: Paper[];
  signature: string;
}

export default function App() {
  const { locale, t } = useI18n();
  const { settings, updateSettings, apiKey, setApiKey, clearKey } = useSettings();
  const reading = useReadingList();
  const [view, setView] = useState<'search' | 'library'>('search');
  const [demoMode, setDemoMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [query, setQuery] = useState('');
  const [queryTouched, setQueryTouched] = useState(false);
  const [yearFrom, setYearFrom] = useState(THIS_YEAR - 8);
  const [yearTo, setYearTo] = useState(THIS_YEAR);
  const [minCitations, setMinCitations] = useState(0);
  const [oaOnly, setOaOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('relevance');
  const [sources, setSources] = useState<Record<SourceId, boolean>>({
    openalex: true,
    crossref: true,
    semanticscholar: false,
  });
  const [keywords, setKeywords] = useState<KeywordSuggestion | null>(null);
  const [keywordTopic, setKeywordTopic] = useState('');
  const [keywordLoading, setKeywordLoading] = useState(false);
  const [keywordError, setKeywordError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [fetched, setFetched] = useState({
    openalex: null as number | null,
    crossref: null as number | null,
    semanticscholar: null as number | null,
  });
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState<Map<string, Paper>>(new Map());
  const [outlinePack, setOutlinePack] = useState<OutlinePack | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [summaryTarget, setSummaryTarget] = useState<Paper | null>(null);
  const [summary, setSummary] = useState<PaperSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<string, PaperSummary>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Keep bundled demo strings synced when user switches language while in demo mode.
  useEffect(() => {
    if (!demoMode) return;
    const bundle = getDemoBundle(locale);
    setTopic(bundle.topic);
    setKeywordTopic(bundle.topic);
    setSummaries(bundle.summaries);
    setOutlinePack((prev) =>
      prev
        ? {
            outline: bundle.outline,
            papers: bundle.papers,
            signature: bundle.papers.map((paper) => paper.id).join('|'),
          }
        : prev,
    );
    if (summaryTarget) {
      setSummary(getDemoSummary(summaryTarget.id, locale));
    }
  }, [demoMode, locale, summaryTarget]);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeSummary = useCallback(() => setSummaryTarget(null), []);
  const savedIds = new Set(reading.items.map((item) => item.id));
  const selectedList = [...selected.values()];
  const exportPapers = selectedList.length > 0 ? selectedList : papers;
  const selectedIds = selectedList.map((paper) => paper.id).join('|');

  function startDemoMode() {
    const bundle = getDemoBundle(locale);
    setDemoMode(true);
    setView('search');
    setTopic(bundle.topic);
    setQuery(bundle.query);
    setQueryTouched(false);
    setYearFrom(bundle.yearFrom);
    setYearTo(bundle.yearTo);
    setMinCitations(0);
    setOaOnly(false);
    setSort('relevance');
    setKeywords(bundle.keywords);
    setKeywordTopic(bundle.topic);
    setKeywordError(null);
    setPapers(bundle.papers);
    setFetched({ openalex: bundle.papers.length, crossref: null, semanticscholar: null });
    setSearched(true);
    setSearching(false);
    setSearchError(null);
    setWarnings([]);
    setPage(1);
    setHasMore(false);
    setSelected(new Map());
    setSummaries(bundle.summaries);
    setOutlineError(null);
    setOutlinePack({
      outline: bundle.outline,
      papers: bundle.papers,
      signature: bundle.papers.map((paper) => paper.id).join('|'),
    });
    setToast(t('toastDemoLoaded'));
    setStatus(t('toastDemoLoaded'));
  }

  function exitDemoMode() {
    setDemoMode(false);
    setTopic('');
    setQuery('');
    setQueryTouched(false);
    setKeywords(null);
    setKeywordTopic('');
    setPapers([]);
    setSearched(false);
    setSelected(new Map());
    setOutlinePack(null);
    setSummaryTarget(null);
    setSummary(null);
    setSummaries({});
    setToast(t('toastDemoExited'));
    setStatus(t('toastDemoExited'));
  }

  async function notifyCopy(text: string, ok: string) {
    try {
      await copyText(text);
      setToast(ok);
    } catch {
      setToast(t('errCopyFailed'));
    }
  }

  function changeTopic(value: string) {
    setTopic(value);
    if (!queryTouched) setQuery(value);
  }

  function applyExample(value: string) {
    setTopic(value);
    setQuery(value);
    setQueryTouched(false);
  }

  async function onSuggest() {
    if (demoMode) {
      const bundle = getDemoBundle(locale);
      setKeywords(bundle.keywords);
      setKeywordTopic(topic.trim() || bundle.topic);
      setKeywordError(null);
      setToast(t('demoNoAiCallNotice'));
      return;
    }
    if (!topic.trim()) {
      setKeywordError(t('errNeedTopic'));
      return;
    }
    if (!apiKey.trim()) {
      setKeywordError(t('errNeedKey'));
      setSettingsOpen(true);
      return;
    }
    setKeywordLoading(true);
    setKeywordError(null);
    try {
      const result = await suggestKeywords({ apiKey, model: settings.model, topic });
      setKeywords(result);
      setKeywordTopic(topic.trim());
      if (!queryTouched) setQuery(result.suggestedQuery);
      setToast(t('toastKeywordsReady'));
    } catch (error) {
      setKeywordError(error instanceof Error ? error.message : t('errSuggestFailed'));
    } finally {
      setKeywordLoading(false);
    }
  }

  async function runSearch(nextPage: number) {
    const q = query.trim() || topic.trim();
    if (!q) {
      setSearchError(t('errNeedTopicOrQuery'));
      return;
    }
    let from = yearFrom;
    let to = yearTo;
    if (from > to) {
      const swap = from;
      from = to;
      to = swap;
      setYearFrom(from);
      setYearTo(to);
    }
    from = Math.min(2100, Math.max(1900, Math.round(from)));
    to = Math.min(2100, Math.max(1900, Math.round(to)));
    let mailto = settings.mailto.trim();
    const localWarnings: string[] = [];
    if (mailto && !isEmail(mailto)) {
      localWarnings.push(t('errInvalidMailto'));
      mailto = '';
    }
    setSearching(true);
    setSearchError(null);
    setSearched(true);
    try {
      const report = await searchPapers({
        query: q,
        yearFrom: from,
        yearTo: to,
        minCitations: Math.max(0, minCitations),
        oaOnly,
        sort,
        page: nextPage,
        perPage: PER_PAGE,
        mailto,
        sources,
      });
      setPapers(report.papers);
      setWarnings([...localWarnings, ...report.warnings]);
      setFetched(report.fetched);
      setHasMore(report.hasMore);
      const bits = [
        sources.openalex ? `OpenAlex ${report.fetched.openalex ?? t('statusSourceFailed')}` : '',
        sources.crossref ? `Crossref ${report.fetched.crossref ?? t('statusSourceFailed')}` : '',
        sources.semanticscholar ? `Semantic Scholar ${report.fetched.semanticscholar ?? t('statusSourceFailed')}` : '',
      ].filter(Boolean);
      setStatus(t('statusSearchDone', { bits: bits.join(', '), count: report.papers.length }));
    } catch (error) {
      setPapers([]);
      setWarnings(localWarnings);
      setSearchError(error instanceof Error ? error.message : t('errSearchFailed'));
      setStatus(t('statusSearchFailed'));
    } finally {
      setSearching(false);
    }
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    if (demoMode) setDemoMode(false);
    setPage(1);
    setSelected(new Map());
    setOutlinePack(null);
    void runSearch(1);
  }

  function togglePaper(paper: Paper) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(paper.id)) next.delete(paper.id);
      else next.set(paper.id, paper);
      return next;
    });
  }

  async function generateOutline(list: Paper[]) {
    if (demoMode) {
      const bundle = getDemoBundle(locale);
      setOutlineError(null);
      setOutlinePack({
        outline: bundle.outline,
        papers: bundle.papers,
        signature: bundle.papers.map((paper) => paper.id).join('|'),
      });
      setToast(t('demoNoAiCallNotice'));
      return;
    }
    const batch = list.slice(0, 12);
    if (batch.length === 0) {
      setOutlineError(t('errNoPapersForOutline'));
      return;
    }
    if (!apiKey.trim()) {
      setOutlineError(t('errNeedKey'));
      setSettingsOpen(true);
      return;
    }
    if (list.length > 12) setToast(t('toastBatchLimit'));
    setOutlineLoading(true);
    setOutlineError(null);
    try {
      const result = await draftOutline({ apiKey, model: settings.model, topic, papers: batch });
      setOutlinePack({ ...result, signature: batch.map((paper) => paper.id).join('|') });
      setToast(t('toastOutlineReady'));
    } catch (error) {
      setOutlineError(error instanceof Error ? error.message : t('errOutlineFailed'));
    } finally {
      setOutlineLoading(false);
    }
  }

  async function openSummary(paper: Paper, force = false) {
    setSummaryTarget(paper);
    if (demoMode) {
      const demoSummary = getDemoSummary(paper.id, locale);
      setSummary(demoSummary);
      setSummaryError(demoSummary ? null : t('demoSummaryFallbackNotice'));
      setSummaryLoading(false);
      return;
    }
    const cached = summaries[paper.id];
    if (cached && !force) {
      setSummary(cached);
      setSummaryError(null);
      setSummaryLoading(false);
      return;
    }
    if (!apiKey.trim()) {
      setSummary(null);
      setSummaryError(t('errNeedKeySummary'));
      setSettingsOpen(true);
      return;
    }
    setSummary(null);
    setSummaryError(null);
    setSummaryLoading(true);
    try {
      const result = await summarizePaper({ apiKey, model: settings.model, topic, paper });
      setSummary(result);
      setSummaries((prev) => ({ ...prev, [paper.id]: result }));
      if (reading.items.some((item) => item.id === paper.id)) reading.updateItem(paper.id, { summary: result });
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : t('errSummaryFailed'));
    } finally {
      setSummaryLoading(false);
    }
  }

  function savePapers(list: Paper[], withSummary?: PaperSummary | null) {
    if (list.length === 0) return;
    reading.addPapers(list, withSummary);
    setToast(list.length === 1 ? t('toastAddedOne') : t('toastAddedMany', { count: list.length }));
  }

  const sourceLine = [
    sources.openalex ? `OpenAlex ${fetched.openalex ?? '—'}` : '',
    sources.crossref ? `Crossref ${fetched.crossref ?? '—'}` : '',
    sources.semanticscholar ? `Semantic Scholar ${fetched.semanticscholar ?? '—'}` : '',
  ].filter(Boolean);

  return (
    <div className="page">
      <a className="skip" href="#content">
        {t('skipToContent')}
      </a>
      <header className="masthead">
        <div className="wrap mast-row">
          <div className="brand">
            <Mark />
            <div className="brand-text">
              <p className="kicker">{t('appKicker')}</p>
              <h1>{t('appTitle')}</h1>
              <p className="subtitle">{t('appSubtitle')}</p>
            </div>
          </div>
          <div className="mast-actions">
            <nav className="nav-view" aria-label={t('navLabel')}>
              <button
                type="button"
                aria-current={view === 'search' ? 'page' : undefined}
                onClick={() => {
                  setView('search');
                  window.scrollTo({ top: 0 });
                }}
              >
                {t('navSearch')}
              </button>
              <button
                type="button"
                aria-current={view === 'library' ? 'page' : undefined}
                onClick={() => {
                  setView('library');
                  window.scrollTo({ top: 0 });
                }}
                data-testid="nav-library"
              >
                {t('navLibrary')} <span className="count-pill">{reading.items.length}</span>
              </button>
            </nav>
            <LanguageToggle />
            <ThemeToggle />
            <button
              type="button"
              className="btn ghost"
              onClick={() => setSettingsOpen(true)}
              data-testid="open-settings-btn"
            >
              {t('btnSettings')}
            </button>
            <p className={demoMode ? 'key-state is-demo' : 'key-state'}>
              {demoMode ? t('demoActiveBadge') : apiKey.trim() ? t('keySet') : t('keyUnset')}
            </p>
          </div>
        </div>
      </header>
      <main id="content" className="wrap">
        {view === 'search' ? (
          <>
            {demoMode ? (
              <DemoBanner onExit={exitDemoMode} />
            ) : !searched ? (
              <LocalFirstHero onStartDemo={startDemoMode} onOpenSettings={() => setSettingsOpen(true)} />
            ) : null}

            <form className="panel" onSubmit={onSearch}>
              <p className="panel-kicker">{t('panelTopicKicker')}</p>
              <div className="form-grid">
                <div className="field wide">
                  <label htmlFor="topic">{t('topicLabel')}</label>
                  <textarea
                    id="topic"
                    rows={2}
                    value={topic}
                    placeholder={t('topicPlaceholder')}
                    onChange={(event) => changeTopic(event.target.value)}
                  />
                </div>
                <div className="field wide">
                  <span id="examples-label" className="field-label">
                    {t('examplesLabel')}
                  </span>
                  <div className="examples" role="group" aria-labelledby="examples-label">
                    {EXAMPLES.map((example) => (
                      <button
                        key={example}
                        type="button"
                        className={topic === example ? 'chip active' : 'chip'}
                        onClick={() => applyExample(example)}
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field wide">
                  <label htmlFor="query">{t('queryLabel')}</label>
                  <input
                    id="query"
                    value={query}
                    placeholder={t('queryPlaceholder')}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setQueryTouched(true);
                    }}
                  />
                  <p className="help">{t('queryHelp')}</p>
                </div>
              </div>
              <div className="actions">
                <Button variant="primary" onClick={() => void onSuggest()} disabled={keywordLoading}>
                  {keywordLoading ? t('btnSuggestKeywordsLoading') : t('btnSuggestKeywords')}
                </Button>
                {!demoMode ? (
                  <Button onClick={startDemoMode} data-testid="form-demo-btn">
                    {t('btnTryDemo')}
                  </Button>
                ) : null}
              </div>
              {keywordError ? (
                <p className="callout bad" role="alert">
                  {keywordError}
                </p>
              ) : null}
              {keywords ? (
                <KeywordPanel
                  suggestion={keywords}
                  stale={!demoMode && keywordTopic !== topic.trim()}
                  model={settings.model.trim() || 'grok-4.7'}
                  demoMode={demoMode}
                  onUse={(value) => {
                    setQuery(value);
                    setQueryTouched(true);
                  }}
                  onNotice={setToast}
                />
              ) : null}

              <p className="panel-kicker">{t('panelSearchKicker')}</p>
              <div className="filters">
                <div className="field">
                  <label htmlFor="year-from">{t('yearFrom')}</label>
                  <input
                    id="year-from"
                    type="number"
                    inputMode="numeric"
                    min={1900}
                    max={2100}
                    value={yearFrom}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (Number.isFinite(next)) setYearFrom(next);
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="year-to">{t('yearTo')}</label>
                  <input
                    id="year-to"
                    type="number"
                    inputMode="numeric"
                    min={1900}
                    max={2100}
                    value={yearTo}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (Number.isFinite(next)) setYearTo(next);
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="min-cites">{t('minCitations')}</label>
                  <input
                    id="min-cites"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={minCitations}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (Number.isFinite(next)) setMinCitations(Math.max(0, next));
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="sort">{t('sortLabel')}</label>
                  <select id="sort" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
                    <option value="relevance">{t('sortRelevance')}</option>
                    <option value="citations">{t('sortCitations')}</option>
                    <option value="year">{t('sortYear')}</option>
                  </select>
                </div>
                <div className="source-row">
                  <label className="check">
                    <input type="checkbox" checked={oaOnly} onChange={(event) => setOaOnly(event.target.checked)} />
                    {t('oaOnly')}
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={sources.openalex}
                      onChange={(event) => setSources((prev) => ({ ...prev, openalex: event.target.checked }))}
                    />
                    {t('sourceOpenAlex')}
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={sources.crossref}
                      onChange={(event) => setSources((prev) => ({ ...prev, crossref: event.target.checked }))}
                    />
                    {t('sourceCrossref')}
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={sources.semanticscholar}
                      onChange={(event) => setSources((prev) => ({ ...prev, semanticscholar: event.target.checked }))}
                    />
                    {t('sourceS2')}
                  </label>
                </div>
              </div>
              <div className="filter-actions">
                <Button variant="primary" type="submit" disabled={searching}>
                  {searching ? t('btnSearchLoading') : t('btnSearch')}
                </Button>
                <p className="help">{t('searchHelp', { perPage: PER_PAGE })}</p>
              </div>
            </form>

            <div className="workspace">
              <section
                className={searching ? 'results is-loading' : 'results'}
                aria-busy={searching}
                aria-labelledby="results-title"
              >
                <div className="keyword-head">
                  <h2 id="results-title">{t('resultsTitle')}</h2>
                  {searched ? (
                    <p className="status-line">
                      {demoMode
                        ? t('resultsDemoSummary', { count: papers.length })
                        : t('resultsSummary', { sources: sourceLine.join(' · '), count: papers.length })}
                    </p>
                  ) : null}
                </div>
                {searchError ? (
                  <p className="callout bad" role="alert">
                    {searchError}
                  </p>
                ) : null}
                {warnings.length > 0 ? (
                  <div className="callout warn" role={papers.length === 0 ? 'alert' : 'status'}>
                    {warnings.map((warning) => (
                      <p key={warning}>{warning}</p>
                    ))}
                  </div>
                ) : null}
                {searching && papers.length === 0 ? (
                  <div className="skeletons" aria-hidden="true">
                    <div className="skeleton" />
                    <div className="skeleton" />
                    <div className="skeleton" />
                  </div>
                ) : null}
                {!searched && !searching ? (
                  <div className="empty">
                    <p>{t('emptyInitialTitle')}</p>
                    <p className="help">{t('emptyInitialBody')}</p>
                    <div className="actions">
                      <Button variant="primary" onClick={startDemoMode}>
                        {t('btnTryDemo')}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {searched && !searching && papers.length === 0 ? (
                  <div className="empty">
                    <p>{t('emptyNoMatchesTitle')}</p>
                    <p className="help">{t('emptyNoMatchesBody')}</p>
                  </div>
                ) : null}
                {papers.map((paper, index) => (
                  <PaperCard
                    key={paper.id}
                    paper={paper}
                    index={index + 1}
                    selected={selected.has(paper.id)}
                    saved={savedIds.has(paper.id)}
                    demoMode={demoMode}
                    onToggle={togglePaper}
                    onSummarize={(item) => void openSummary(item)}
                    onSave={(item) => savePapers([item], summaries[item.id] ?? null)}
                    onCopyGbt={(item) => void notifyCopy(formatGbt7714(item), t('toastCopiedGbt'))}
                    onCopyBib={(item) => void notifyCopy(formatBibTeX(item), t('toastCopiedBib'))}
                  />
                ))}
                {searched && !demoMode ? (
                  <div className="pager">
                    <Button
                      onClick={() => {
                        const next = Math.max(1, page - 1);
                        setPage(next);
                        void runSearch(next);
                      }}
                      disabled={page <= 1 || searching}
                    >
                      {t('pagerPrev')}
                    </Button>
                    <span>{t('pagerPage', { page })}</span>
                    <Button
                      onClick={() => {
                        const next = page + 1;
                        setPage(next);
                        void runSearch(next);
                      }}
                      disabled={!hasMore || searching}
                    >
                      {t('pagerNext')}
                    </Button>
                  </div>
                ) : null}
              </section>
              <OutlinePanel
                selected={selectedList}
                pageCount={papers.length}
                outline={outlinePack?.outline ?? null}
                outlinePapers={outlinePack?.papers ?? []}
                stale={!demoMode && outlinePack != null && selectedList.length > 0 && outlinePack.signature !== selectedIds}
                loading={outlineLoading}
                error={outlineError}
                demoMode={demoMode}
                onGenerateSelected={() => void generateOutline(selectedList)}
                onGeneratePage={() => void generateOutline(papers)}
                onClearSelection={() => setSelected(new Map())}
                onExportGbt={() => {
                  downloadText('gbt7714-references.txt', formatGbtList(exportPapers), 'text/plain;charset=utf-8');
                  setToast(t('toastDownloadedGbt'));
                }}
                onExportBib={() => {
                  downloadText('references.bib', formatBibTeXList(exportPapers), 'application/x-bibtex;charset=utf-8');
                  setToast(t('toastDownloadedBib'));
                }}
                onCopyGbt={() => void notifyCopy(formatGbtList(exportPapers), t('toastCopiedGbt'))}
                onCopyBib={() => void notifyCopy(formatBibTeXList(exportPapers), t('toastCopiedBib'))}
                onSaveSelected={() => savePapers(selectedList)}
                onNotice={setToast}
              />
            </div>
          </>
        ) : (
          <ReadingListView
            items={reading.items}
            storageError={reading.storageError}
            onUpdate={reading.updateItem}
            onRemove={reading.removeItem}
            onImport={reading.importJson}
            onExportJson={reading.exportJson}
            onNotice={setToast}
          />
        )}
        <footer className="footer">
          <p>{t('footerDisclaimer')}</p>
        </footer>
      </main>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {status}
        {toast ? ` ${toast}` : ''}
      </div>
      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
      {settingsOpen ? (
        <SettingsDialog
          settings={settings}
          apiKey={apiKey}
          onSettings={updateSettings}
          onApiKey={setApiKey}
          onClearKey={() => {
            clearKey();
            setToast(t('toastKeyCleared'));
          }}
          onClose={closeSettings}
        />
      ) : null}
      {summaryTarget ? (
        <SummaryDialog
          paper={summaryTarget}
          summary={summary}
          loading={summaryLoading}
          error={summaryError}
          demoMode={demoMode}
          saved={savedIds.has(summaryTarget.id)}
          onClose={closeSummary}
          onRetry={() => void openSummary(summaryTarget, true)}
          onSave={() => savePapers([summaryTarget], summary)}
        />
      ) : null}
    </div>
  );
}
