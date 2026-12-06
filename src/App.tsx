import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from './components/Button';
import { DemoBanner } from './components/DemoBanner';
import { KeywordPanel } from './components/KeywordPanel';
import { LanguageToggle } from './components/LanguageToggle';
import { LocalFirstHero } from './components/LocalFirstHero';
import { Mark } from './components/Mark';
import { OutlinePanel } from './components/OutlinePanel';
import { PaperCard } from './components/PaperCard';
import { PdfPreviewDialog } from './components/PdfPreviewDialog';
import { PipelineView } from './components/PipelineView';
import { ReadingListView } from './components/ReadingListView';
import { ReferenceImports } from './components/ReferenceImports';
import { ResultsView } from './components/ResultsView';
import { SettingsDialog } from './components/SettingsDialog';
import { SummaryDialog } from './components/SummaryDialog';
import { ThemeToggle } from './components/ThemeToggle';
import { getDemoBundle, getDemoSummary } from './demo';
import { useBridgeHealth } from './hooks/useBridgeHealth';
import { useProjects } from './hooks/useProjects';
import { useReadingList, useSettings } from './hooks/useWorkspace';
import { useI18n } from './i18n';
import { formatBibTeX, formatBibTeXList } from './lib/bibtex';
import type { LiteratureOutline } from './lib/citations';
import { dedupePapers } from './lib/dedupe';
import { copyText, downloadText } from './lib/download';
import { formatGbt7714, formatGbtList } from './lib/gbt7714';
import { draftOutline, suggestKeywords, summarizePaper } from './lib/literatureAi';
import { PROVIDERS } from './lib/providers';
import { mergePapers, searchPapers } from './lib/search';
import { isEmail } from './lib/text';
import { findOpenAccess } from './lib/unpaywall';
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
const VIEWS = [
  ['pipeline', 'navPipeline'],
  ['results', 'navResults'],
  ['search', 'navSearch'],
  ['library', 'navLibrary'],
] as const;

type View = (typeof VIEWS)[number][0];

interface OutlinePack {
  outline: LiteratureOutline;
  papers: Paper[];
  signature: string;
}

export default function App() {
  const { locale, t } = useI18n();
  const { settings, updateSettings, apiKey, config, bridgeConfig, setApiKey } = useSettings();
  const reading = useReadingList();
  const [view, setView] = useState<View>('pipeline');
  const [demoMode, setDemoMode] = useState(false);
  const bridge = useBridgeHealth(bridgeConfig, demoMode);
  const projects = useProjects();
  const libraryImports = reading.items.filter((item) => item.paper.sources.includes('imported')).map((item) => item.paper);
  const manualRequests = useRef<AbortController | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [topicOverride, setTopic] = useState<string | null>(null);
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
  const [pdfPreview, setPdfPreview] = useState<{ title: string; url: string } | null>(null);
  const [oaLookupId, setOaLookupId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeSummary = useCallback(() => setSummaryTarget(null), []);
  const closePdfPreview = useCallback(() => setPdfPreview(null), []);
  const demo = demoMode ? getDemoBundle(locale) : null;
  const topic = topicOverride ?? demo?.topic ?? '';
  const visibleKeywords = demo?.keywords ?? keywords;
  const savedIds = new Set(reading.items.map((item) => item.id));
  const selectedList = [...selected.values()];
  const exportPapers = selectedList.length > 0 ? selectedList : papers;
  const selectedIds = selectedList.map((paper) => paper.id).join('|');

  function manualSignal() {
    manualRequests.current ??= new AbortController();
    return manualRequests.current.signal;
  }

  function startDemoMode() {
    const bundle = getDemoBundle(locale);
    projects.cancel();
    manualRequests.current?.abort();
    manualRequests.current = null;
    setDemoMode(true);
    setView('search');
    setTopic(null);
    setQuery(bundle.query);
    setQueryTouched(false);
    setYearFrom(bundle.yearFrom);
    setYearTo(bundle.yearTo);
    setMinCitations(0);
    setOaOnly(false);
    setSort('relevance');
    setKeywords(null);
    setKeywordTopic('');
    setKeywordError(null);
    setKeywordLoading(false);
    setPapers(bundle.papers);
    setFetched({ openalex: bundle.papers.length, crossref: null, semanticscholar: null });
    setSearched(true);
    setSearching(false);
    setSearchError(null);
    setWarnings([]);
    setPage(1);
    setHasMore(false);
    setSelected(new Map());
    setSummaries({});
    setSummaryTarget(null);
    setSummary(null);
    setSummaryError(null);
    setSummaryLoading(false);
    setOutlineError(null);
    setOutlineLoading(false);
    setOutlinePack(null);
    setToast(t('toastDemoLoaded'));
    setStatus(t('toastDemoLoaded'));
  }

  function exitDemoMode(keepQuery = false) {
    setDemoMode(false);
    setTopic(keepQuery ? topic : null);
    if (!keepQuery) {
      setQuery('');
      setQueryTouched(false);
    }
    setKeywords(null);
    setKeywordTopic('');
    setPapers([]);
    setSearched(false);
    setSelected(new Map());
    setOutlinePack(null);
    setSummaryTarget(null);
    setSummary(null);
    setSummaryError(null);
    setSummaries({});
    setToast(t('toastDemoExited'));
    setStatus(t('toastDemoExited'));
  }

  function navigate(next: View) {
    if (demoMode && (next === 'pipeline' || next === 'results')) exitDemoMode();
    setView(next);
    window.scrollTo({ top: 0 });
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
    const signal = manualSignal();
    try {
      const result = await suggestKeywords({ config, topic, signal });
      if (signal.aborted) return;
      setKeywords(result);
      setKeywordTopic(topic.trim());
      if (!queryTouched) setQuery(result.suggestedQuery);
      setToast(t('toastKeywordsReady'));
    } catch (error) {
      if (!signal.aborted) setKeywordError(error instanceof Error ? error.message : t('errSuggestFailed'));
    } finally {
      if (!signal.aborted) setKeywordLoading(false);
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
    const signal = manualSignal();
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
      }, signal);
      if (signal.aborted) return;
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
      if (signal.aborted) return;
      setPapers([]);
      setWarnings(localWarnings);
      setSearchError(error instanceof Error ? error.message : t('errSearchFailed'));
      setStatus(t('statusSearchFailed'));
    } finally {
      if (!signal.aborted) setSearching(false);
    }
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    if (demoMode) exitDemoMode(true);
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
    const signal = manualSignal();
    try {
      const result = await draftOutline({ config, topic, papers: batch, signal });
      if (signal.aborted) return;
      setOutlinePack({ ...result, signature: batch.map((paper) => paper.id).join('|') });
      setToast(t('toastOutlineReady'));
    } catch (error) {
      if (!signal.aborted) setOutlineError(error instanceof Error ? error.message : t('errOutlineFailed'));
    } finally {
      if (!signal.aborted) setOutlineLoading(false);
    }
  }

  async function openSummary(paper: Paper, force = false) {
    setSummaryTarget(paper);
    if (demoMode) return;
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
    const signal = manualSignal();
    try {
      const result = await summarizePaper({ config, topic, paper, signal });
      if (signal.aborted) return;
      setSummary(result);
      setSummaries((prev) => ({ ...prev, [paper.id]: result }));
      if (reading.items.some((item) => item.id === paper.id)) reading.updateItem(paper.id, { summary: result });
    } catch (error) {
      if (!signal.aborted) setSummaryError(error instanceof Error ? error.message : t('errSummaryFailed'));
    } finally {
      if (!signal.aborted) setSummaryLoading(false);
    }
  }

  function savePapers(list: Paper[], withSummary?: PaperSummary | null) {
    if (list.length === 0) return;
    reading.addPapers(list, withSummary);
    setToast(list.length === 1 ? t('toastAddedOne') : t('toastAddedMany', { count: list.length }));
  }

  async function lookupPaperOa(paper: Paper) {
    if (!paper.doi || oaLookupId) return;
    if (!isEmail(settings.mailto)) {
      setToast(t('paperOaNeedEmail'));
      setSettingsOpen(true);
      return;
    }
    setOaLookupId(paper.id);
    try {
      const found = await findOpenAccess(paper.doi, settings.mailto, manualSignal());
      if (!found?.isOpenAccess || (!found.pdfUrl && !found.landingUrl)) {
        setToast(t('paperOaNotFound'));
        return;
      }
      const enriched: Paper = {
        ...paper,
        isOpenAccess: true,
        pdfUrl: found.pdfUrl ?? paper.pdfUrl ?? null,
        oaUrl: found.landingUrl ?? found.pdfUrl ?? paper.oaUrl,
      };
      setPapers((prev) => prev.map((item) => (item.id === paper.id ? enriched : item)));
      setSelected((prev) => {
        if (!prev.has(paper.id)) return prev;
        const next = new Map(prev);
        next.set(paper.id, enriched);
        return next;
      });
      setToast(t('paperOaFound'));
    } catch (error) {
      setToast(error instanceof Error ? error.message : t('paperOaNotFound'));
    } finally {
      setOaLookupId(null);
    }
  }

  const sourceLine = [
    sources.openalex ? `OpenAlex ${fetched.openalex ?? '—'}` : '',
    sources.crossref ? `Crossref ${fetched.crossref ?? '—'}` : '',
    sources.semanticscholar ? `Semantic Scholar ${fetched.semanticscholar ?? '—'}` : '',
  ].filter(Boolean);
  const visibleSummary = demo && summaryTarget ? getDemoSummary(summaryTarget.id, locale) : summary;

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
              {VIEWS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-current={view === id ? 'page' : undefined}
                  onClick={() => navigate(id)}
                  data-testid={`nav-${id}`}
                >
                  {t(label)}{id === 'library' && <> <span className="count-pill">{reading.items.length}</span></>}
                </button>
              ))}
            </nav>
            <div className="mast-controls">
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
              <p
                className={
                  demoMode
                    ? 'key-state is-demo'
                    : config.provider === 'bridge' && bridge.status === 'connected'
                      ? 'key-state is-ok'
                      : 'key-state'
                }
              >
                {demoMode
                  ? t('demoActiveBadge')
                  : config.provider === 'bridge'
                    ? bridge.status === 'connected'
                      ? bridge.engine
                        ? `${t('statusBridgeConnected')} (${bridge.engine})`
                        : t('statusBridgeConnected')
                      : bridge.status === 'checking'
                        ? t('statusBridgeChecking')
                        : t('statusBridgeDisconnected')
                    : apiKey.trim()
                      ? t('keySet')
                      : t('keyUnset')}
              </p>
            </div>
          </div>
        </div>
      </header>
      <main id="content" className="wrap">
        {demoMode ? (
          <DemoBanner onExit={() => exitDemoMode()} onOpenSettings={() => setSettingsOpen(true)} />
        ) : view === 'pipeline' || (view === 'search' && !searched) ? (
          <LocalFirstHero
            bridgeStatus={bridge.status}
            bridgeEngine={bridge.engine}
            bridgeHasToken={bridge.hasToken}
            onRecheckBridge={bridge.recheck}
            onStartDemo={startDemoMode}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : null}
        {view === 'pipeline' ? (
          <PipelineView
            workspace={projects}
            config={config}
            email={settings.mailto}
            libraryImports={libraryImports}
            onSettings={() => setSettingsOpen(true)}
            onImport={() => navigate('library')}
            onSave={(paper, paperSummary) => savePapers([paper], paperSummary)}
            onPreviewPdf={(paper, url) => setPdfPreview({ title: paper.title, url })}
          />
        ) : view === 'results' ? (
          <ResultsView
            key={projects.project?.id ?? 'none'}
            workspace={projects}
            config={config}
            email={settings.mailto}
            onProject={() => navigate('pipeline')}
            onSettings={() => setSettingsOpen(true)}
          />
        ) : view === 'search' ? (
          <>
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
              {visibleKeywords ? (
                <KeywordPanel
                  suggestion={visibleKeywords}
                  stale={!demoMode && keywordTopic !== topic.trim()}
                  model={config.model.trim() || PROVIDERS[config.provider].model}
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
                    oaLookingUp={oaLookupId === paper.id}
                    onToggle={togglePaper}
                    onSummarize={(item) => void openSummary(item)}
                    onSave={(item) => savePapers([item], demo?.summaries[item.id] ?? summaries[item.id] ?? null)}
                    onCopyGbt={(item) => void notifyCopy(formatGbt7714(item), t('toastCopiedGbt'))}
                    onCopyBib={(item) => void notifyCopy(formatBibTeX(item), t('toastCopiedBib'))}
                    onPreviewPdf={(item, url) => setPdfPreview({ title: item.title, url })}
                    onLookupOa={(item) => void lookupPaperOa(item)}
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
                outline={demo?.outline ?? outlinePack?.outline ?? null}
                outlinePapers={demo?.papers ?? outlinePack?.papers ?? []}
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
          <>
            <ReferenceImports
              email={settings.mailto}
              projectName={projects.project?.topic}
              disabled={projects.busy || projects.loading}
              onImport={(found) => {
                const marked = found.map((paper): Paper => paper.sources.includes('imported')
                  ? paper
                  : { ...paper, sources: [...paper.sources, 'imported'] });
                const imported = dedupePapers(marked, mergePapers);
                reading.addPapers(imported);
                projects.edit((current) => ({
                  ...current,
                  imports: dedupePapers([...current.imports, ...imported], mergePapers),
                }));
              }}
            />
            <ReadingListView
              items={reading.items}
              storageError={reading.storageError}
              onUpdate={reading.updateItem}
              onRemove={reading.removeItem}
              onImport={reading.importJson}
              onExportJson={reading.exportJson}
              onNotice={setToast}
            />
          </>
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
          config={config}
          demoMode={demoMode}
          bridgeStatus={bridge.status}
          bridgeEngine={bridge.engine}
          onBridgeStatusChange={bridge.syncStatus}
          onSettings={updateSettings}
          onApiKey={setApiKey}
          onClearKey={() => {
            setApiKey('');
            setToast(t('toastKeyCleared'));
          }}
          onClose={closeSettings}
        />
      ) : null}
      {pdfPreview ? (
        <PdfPreviewDialog
          title={pdfPreview.title}
          url={pdfPreview.url}
          onClose={closePdfPreview}
        />
      ) : null}
      {summaryTarget ? (
        <SummaryDialog
          paper={summaryTarget}
          summary={visibleSummary}
          loading={summaryLoading}
          error={demo ? (visibleSummary ? null : t('demoSummaryFallbackNotice')) : summaryError}
          demoMode={demoMode}
          saved={savedIds.has(summaryTarget.id)}
          onClose={closeSummary}
          onRetry={() => void openSummary(summaryTarget, true)}
          onSave={() => savePapers([summaryTarget], visibleSummary)}
        />
      ) : null}
    </div>
  );
}
