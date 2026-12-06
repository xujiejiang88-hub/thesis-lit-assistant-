import { PipelineView } from './components/PipelineView';
import { ResultsView } from './components/ResultsView';
import { ReferenceImports } from './components/ReferenceImports';
import { useProjects } from './hooks/useProjects';
import { dedupePapers } from './lib/dedupe';
import { PROVIDERS } from './lib/providers';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from './components/Button';
import { KeywordPanel } from './components/KeywordPanel';
import { LocalAiIntro } from './components/LocalAiIntro';
import { Mark } from './components/Mark';
import { OutlinePanel } from './components/OutlinePanel';
import { PaperCard } from './components/PaperCard';
import { ReadingListView } from './components/ReadingListView';
import { SettingsDialog } from './components/SettingsDialog';
import { SummaryDialog } from './components/SummaryDialog';
import { useBridgeHealth } from './hooks/useBridgeHealth';
import { useTheme, type Theme } from './hooks/useTheme';
import { useReadingList, useSettings } from './hooks/useWorkspace';
import { formatBibTeX, formatBibTeXList } from './lib/bibtex';
import type { LiteratureOutline } from './lib/citations';
import { copyText, downloadText } from './lib/download';
import { formatGbt7714, formatGbtList } from './lib/gbt7714';
import { draftOutline, suggestKeywords, summarizePaper } from './lib/literatureAi';
import { mergePapers, searchPapers } from './lib/search';
import { isEmail } from './lib/text';
import type { KeywordSuggestion, Paper, PaperSummary, SortKey, SourceId } from './types';

const EXAMPLES = [
  '锂离子电池正极材料改性',
  'CO2 capture by amine absorption',
  '渗透汽化膜有机溶剂脱水',
  '微通道反应器连续流合成',
  '氨合成铁催化剂活性相',
];

const PER_PAGE = 12;
const THIS_YEAR = new Date().getFullYear();

interface OutlinePack {
  outline: LiteratureOutline;
  papers: Paper[];
  signature: string;
}

export default function App() {
  const { settings, updateSettings, apiKey, config, setApiKey, bridgeKey } = useSettings();
  const bridge = useBridgeHealth(settings.backends.bridge.baseUrl, bridgeKey);
  const { theme, changeTheme } = useTheme();
  const reading = useReadingList();
  const [view, setView] = useState<'pipeline' | 'results' | 'search' | 'library'>('pipeline');
  const projects = useProjects();
  const libraryImports = reading.items.filter((item) => item.paper.sources.includes('imported')).map((item) => item.paper);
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
  const [fetched, setFetched] = useState({ openalex: null as number | null, crossref: null as number | null, semanticscholar: null as number | null });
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

  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeSummary = useCallback(() => setSummaryTarget(null), []);

  function openBridgeSettings() {
    updateSettings({ provider: 'bridge' });
    setSettingsOpen(true);
  }

  function openCloudSettings() {
    if (config.provider === 'bridge') updateSettings({ provider: 'grok' });
    setSettingsOpen(true);
  }

  const savedIds = new Set(reading.items.map((item) => item.id));
  const selectedList = [...selected.values()];
  const exportPapers = selectedList.length > 0 ? selectedList : papers;
  const selectedIds = selectedList.map((paper) => paper.id).join('|');

  async function notifyCopy(text: string, ok: string) {
    try {
      await copyText(text);
      setToast(ok);
    } catch {
      setToast('复制失败，请检查浏览器权限。');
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
    if (!topic.trim()) {
      setKeywordError('请先填写研究主题。');
      return;
    }
    if (!apiKey.trim()) {
      setKeywordError('请先配置当前 AI 后端的密钥或桥接令牌。');
      setSettingsOpen(true);
      return;
    }
    setKeywordLoading(true);
    setKeywordError(null);
    try {
      const result = await suggestKeywords({ config, topic });
      setKeywords(result);
      setKeywordTopic(topic.trim());
      if (!queryTouched) setQuery(result.suggestedQuery);
      setToast('检索词已生成');
    } catch (error) {
      setKeywordError(error instanceof Error ? error.message : '生成检索词失败');
    } finally {
      setKeywordLoading(false);
    }
  }

  async function runSearch(nextPage: number) {
    const q = query.trim() || topic.trim();
    if (!q) {
      setSearchError('请先填写研究主题或检索词。');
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
      localWarnings.push('设置里的联系邮箱格式不正确，本次没有把它作为 mailto 发给 OpenAlex / Crossref。');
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
        sources.openalex ? `OpenAlex ${report.fetched.openalex ?? '失败'}` : '',
        sources.crossref ? `Crossref ${report.fetched.crossref ?? '失败'}` : '',
        sources.semanticscholar ? `Semantic Scholar ${report.fetched.semanticscholar ?? '失败'}` : '',
      ].filter(Boolean);
      setStatus(`检索完成。${bits.join('，')}。去重筛选后 ${report.papers.length} 篇。`);
    } catch (error) {
      setPapers([]);
      setWarnings(localWarnings);
      setSearchError(error instanceof Error ? error.message : '检索失败');
      setStatus('检索失败');
    } finally {
      setSearching(false);
    }
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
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
    const batch = list.slice(0, 12);
    if (batch.length === 0) {
      setOutlineError('没有可用于提纲的文献。');
      return;
    }
    if (!apiKey.trim()) {
      setOutlineError('请先配置当前 AI 后端的密钥或桥接令牌。');
      setSettingsOpen(true);
      return;
    }
    if (list.length > 12) setToast('一次最多发送 12 篇，已取前 12 篇。');
    setOutlineLoading(true);
    setOutlineError(null);
    try {
      const result = await draftOutline({ config, topic, papers: batch });
      setOutlinePack({ ...result, signature: batch.map((paper) => paper.id).join('|') });
      setToast('综述提纲已生成');
    } catch (error) {
      setOutlineError(error instanceof Error ? error.message : '生成提纲失败');
    } finally {
      setOutlineLoading(false);
    }
  }

  async function openSummary(paper: Paper, force = false) {
    setSummaryTarget(paper);
    const cached = summaries[paper.id];
    if (cached && !force) {
      setSummary(cached);
      setSummaryError(null);
      setSummaryLoading(false);
      return;
    }
    if (!apiKey.trim()) {
      setSummary(null);
      setSummaryError('请先配置当前 AI 后端的密钥或桥接令牌。');
      setSettingsOpen(true);
      return;
    }
    setSummary(null);
    setSummaryError(null);
    setSummaryLoading(true);
    try {
      const result = await summarizePaper({ config, topic, paper });
      setSummary(result);
      setSummaries((prev) => ({ ...prev, [paper.id]: result }));
      if (reading.items.some((item) => item.id === paper.id)) reading.updateItem(paper.id, { summary: result });
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : '生成总结失败');
    } finally {
      setSummaryLoading(false);
    }
  }

  function savePapers(list: Paper[], withSummary?: PaperSummary | null) {
    if (list.length === 0) return;
    reading.addPapers(list, withSummary);
    setToast(list.length === 1 ? '已加入阅读清单' : `已加入 ${list.length} 篇`);
  }

  const sourceLine = [
    sources.openalex ? `OpenAlex ${fetched.openalex ?? '—'}` : '',
    sources.crossref ? `Crossref ${fetched.crossref ?? '—'}` : '',
    sources.semanticscholar ? `Semantic Scholar ${fetched.semanticscholar ?? '—'}` : '',
  ].filter(Boolean);

  return (
    <div className="page">
      <a className="skip" href="#content">
        跳到主要内容
      </a>
      <header className="masthead">
        <div className="wrap mast-row">
          <div className="brand">
            <Mark />
            <h1>毕设文献助手</h1>
          </div>
          <div className="mast-actions">
            <nav className="nav-view" aria-label="工作区">
              <button type="button" aria-current={view === 'pipeline' ? 'page' : undefined} onClick={() => setView('pipeline')}>一键综述</button>
              <button type="button" aria-current={view === 'results' ? 'page' : undefined} onClick={() => setView('results')}>我的成果</button>
              <button type="button" aria-current={view === 'search' ? 'page' : undefined} onClick={() => setView('search')}>
                手动检索
              </button>
              <button type="button" aria-current={view === 'library' ? 'page' : undefined} onClick={() => setView('library')}>
                阅读清单 <span className="count-pill">{reading.items.length}</span>
              </button>
            </nav>
            <div className="mast-controls">
              <label className="theme-control">外观
                <select value={theme} onChange={(event) => changeTheme(event.target.value as Theme)}>
                  <option value="system">跟随系统</option>
                  <option value="light">浅色</option>
                  <option value="dark">深色</option>
                </select>
              </label>
              <Button onClick={() => setSettingsOpen(true)}>设置</Button>
            </div>
          </div>
        </div>
      </header>
      <main id="content" className="wrap">
        {view === 'pipeline' ? (
          <>
            <LocalAiIntro health={bridge} onSettings={openBridgeSettings} onCloudSettings={openCloudSettings} />
            <PipelineView workspace={projects} config={config} email={settings.mailto} libraryImports={libraryImports}
              onSettings={() => setSettingsOpen(true)} onImport={() => setView('library')}
              onSave={(paper, paperSummary) => savePapers([paper], paperSummary)} />
          </>
        ) : view === 'results' ? (
          <ResultsView key={projects.project?.id ?? 'none'} workspace={projects} config={config} email={settings.mailto}
            onProject={() => setView('pipeline')} onSettings={() => setSettingsOpen(true)} />
        ) : view === 'search' ? (
          <>
            <form className="panel" onSubmit={onSearch}>
              <div className="form-grid">
                <div className="field wide">
                  <label htmlFor="topic">研究主题</label>
                  <textarea
                    id="topic"
                    rows={2}
                    value={topic}
                    placeholder="例如：锂离子电池正极材料改性"
                    onChange={(event) => changeTopic(event.target.value)}
                  />
                </div>
                <div className="field wide">
                  <span id="examples-label">化工课题示例</span>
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
                  <label htmlFor="query">检索词</label>
                  <input
                    id="query"
                    value={query}
                    placeholder="留空则使用研究主题。英文关键词通常召回更稳。"
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setQueryTouched(true);
                    }}
                  />
                  <p className="help">OpenAlex 和 Crossref 用这条检索词。中文课题可以直接搜，也可以先生成英文检索词。</p>
                </div>
              </div>
              <div className="actions">
                <Button variant="primary" onClick={() => void onSuggest()} disabled={keywordLoading}>
                  {keywordLoading ? '正在生成检索词…' : '生成检索词'}
                </Button>
              </div>
              {keywordError ? (
                <p className="callout bad" role="alert">
                  {keywordError}
                </p>
              ) : null}
              {keywords ? (
                <KeywordPanel
                  suggestion={keywords}
                  stale={keywordTopic !== topic.trim()}
                  model={config.model.trim() || PROVIDERS[config.provider].model}
                  onUse={(value) => {
                    setQuery(value);
                    setQueryTouched(true);
                  }}
                  onNotice={setToast}
                />
              ) : null}

              <div className="filters">
                <div className="field">
                  <label htmlFor="year-from">起始年</label>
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
                  <label htmlFor="year-to">结束年</label>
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
                  <label htmlFor="min-cites">最少被引</label>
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
                  <label htmlFor="sort">排序</label>
                  <select id="sort" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
                    <option value="relevance">相关度</option>
                    <option value="citations">被引次数</option>
                    <option value="year">发表年份</option>
                  </select>
                </div>
                <div className="source-row">
                  <label className="check">
                    <input type="checkbox" checked={oaOnly} onChange={(event) => setOaOnly(event.target.checked)} />
                    仅开放获取
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={sources.openalex}
                      onChange={(event) => setSources((prev) => ({ ...prev, openalex: event.target.checked }))}
                    />
                    OpenAlex（主）
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={sources.crossref}
                      onChange={(event) => setSources((prev) => ({ ...prev, crossref: event.target.checked }))}
                    />
                    Crossref
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={sources.semanticscholar}
                      onChange={(event) => setSources((prev) => ({ ...prev, semanticscholar: event.target.checked }))}
                    />
                    Semantic Scholar（可选，常返回 429）
                  </label>
                </div>
              </div>
              <div className="filter-actions">
                <Button variant="primary" type="submit" disabled={searching}>
                  {searching ? '正在检索…' : '检索文献'}
                </Button>
                <p className="help">每页从每个已选数据库最多取 {PER_PAGE} 条，按 DOI 合并去重。</p>
              </div>
            </form>

            <div className="workspace">
              <section className={searching ? 'results is-loading' : 'results'} aria-busy={searching} aria-labelledby="results-title">
                <div className="keyword-head">
                  <h2 id="results-title">检索结果</h2>
                  {searched ? <p className="status-line">{sourceLine.join(' · ')} · 本页 {papers.length} 篇</p> : null}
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
                    <p>还没有检索结果。</p>
                    <p className="help">填好课题后按「检索文献」。中文课题可以先生成英文检索词，召回通常更稳。</p>
                  </div>
                ) : null}
                {searched && !searching && papers.length === 0 ? (
                  <div className="empty">
                    <p>没有可展示的文献。</p>
                    <p className="help">可以放宽年份、把最少被引降到 0，或换一条英文检索词。上面的数据库提示也可能是原因。</p>
                  </div>
                ) : null}
                {papers.map((paper, index) => (
                  <PaperCard
                    key={paper.id}
                    paper={paper}
                    index={index + 1}
                    selected={selected.has(paper.id)}
                    saved={savedIds.has(paper.id)}
                    onToggle={togglePaper}
                    onSummarize={(item) => void openSummary(item)}
                    onSave={(item) => savePapers([item], summaries[item.id] ?? null)}
                    onCopyGbt={(item) => void notifyCopy(formatGbt7714(item), '已复制 GB/T 7714')}
                    onCopyBib={(item) => void notifyCopy(formatBibTeX(item), '已复制 BibTeX')}
                  />
                ))}
                {searched ? (
                  <div className="pager">
                    <Button
                      onClick={() => {
                        const next = Math.max(1, page - 1);
                        setPage(next);
                        void runSearch(next);
                      }}
                      disabled={page <= 1 || searching}
                    >
                      上一页
                    </Button>
                    <span>第 {page} 页</span>
                    <Button
                      onClick={() => {
                        const next = page + 1;
                        setPage(next);
                        void runSearch(next);
                      }}
                      disabled={!hasMore || searching}
                    >
                      下一页
                    </Button>
                  </div>
                ) : null}
              </section>
              <OutlinePanel
                selected={selectedList}
                pageCount={papers.length}
                outline={outlinePack?.outline ?? null}
                outlinePapers={outlinePack?.papers ?? []}
                stale={outlinePack != null && selectedList.length > 0 && outlinePack.signature !== selectedIds}
                loading={outlineLoading}
                error={outlineError}
                onGenerateSelected={() => void generateOutline(selectedList)}
                onGeneratePage={() => void generateOutline(papers)}
                onClearSelection={() => setSelected(new Map())}
                onExportGbt={() => {
                  downloadText('gbt7714-references.txt', formatGbtList(exportPapers), 'text/plain;charset=utf-8');
                  setToast('已下载 gbt7714-references.txt');
                }}
                onExportBib={() => {
                  downloadText('references.bib', formatBibTeXList(exportPapers), 'application/x-bibtex;charset=utf-8');
                  setToast('已下载 references.bib');
                }}
                onCopyGbt={() => void notifyCopy(formatGbtList(exportPapers), '已复制 GB/T 7714')}
                onCopyBib={() => void notifyCopy(formatBibTeXList(exportPapers), '已复制 BibTeX')}
                onSaveSelected={() => savePapers(selectedList)}
                onNotice={setToast}
              />
            </div>
          </>
        ) : (
          <>
            <ReferenceImports email={settings.mailto} projectName={projects.project?.topic} disabled={projects.busy}
              onImport={(found) => {
                const imported = dedupePapers(found.map((paper) => ({
                  ...paper, sources: [...new Set<Paper['sources'][number]>([...paper.sources, 'imported'])],
                })), mergePapers);
                reading.addPapers(imported);
                projects.edit((current) => ({ ...current, imports: dedupePapers([...current.imports, ...imported], mergePapers) }));
              }} />
            {!projects.project && <p className="help">建立项目后，可将导入题录用于筛选和综述。</p>}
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
          <p>
            文献来自 OpenAlex、Crossref，以及可选的 Semantic Scholar。写入论文前请对照原文核对 AI 生成的内容和引文。知网等中文库没有免费接口，覆盖有限。
          </p>
        </footer>
      </main>
      <div className="sr-only" aria-live="polite">
        {status}
        {toast}
      </div>
      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
      {settingsOpen ? (
        <SettingsDialog
          settings={settings}
          config={config}
          bridge={bridge}
          onSettings={updateSettings}
          onApiKey={setApiKey}
          onClose={closeSettings}
        />
      ) : null}
      {summaryTarget ? (
        <SummaryDialog
          paper={summaryTarget}
          summary={summary}
          loading={summaryLoading}
          error={summaryError}
          saved={savedIds.has(summaryTarget.id)}
          onClose={closeSummary}
          onRetry={() => void openSummary(summaryTarget, true)}
          onSave={() => savePapers([summaryTarget], summary)}
        />
      ) : null}
    </div>
  );
}
