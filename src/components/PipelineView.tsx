import { useState, type FormEvent } from 'react';
import type { useProjects } from '../hooks/useProjects';
import { formatGbtList } from '../lib/gbt7714';
import { runPipeline } from '../lib/pipeline';
import { invalidateStages, newProject, projectReferences, screenedPapers, SELECT_LIMIT, STAGES, type Project } from '../lib/pipelineModel';
import { PROVIDERS, type LlmConfig } from '../lib/providers';
import { verifyReview } from '../lib/review';
import { safeHttpUrl } from '../lib/text';
import type { KeywordSuggestion, Paper, PaperSummary } from '../types';
import { Button } from './Button';
import { ProjectExports } from './ProjectExports';

type Workspace = ReturnType<typeof useProjects>;
const SUMMARY_FIELDS = { question: '研究问题', method: '方法', findings: '主要发现', relevance: '与课题的关系' } as const;
const KEYWORD_FIELDS = {
  englishKeywords: '英文关键词', chineseKeywords: '中文关键词', booleanQueryEn: '英文布尔检索式',
  booleanQueryZh: '中文布尔检索式', suggestedQuery: '建议英文查询',
} as const;

interface Props {
  workspace: Workspace;
  config: LlmConfig;
  email: string;
  libraryImports: Paper[];
  onSettings: () => void;
  onImport: () => void;
  onSave: (paper: Paper, summary?: PaperSummary) => void;
}

export function PipelineView({ workspace, config, email, libraryImports, onSettings, onImport, onSave }: Props) {
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<Project['mode']>('auto');
  const [includeImports, setIncludeImports] = useState(true);
  const [useS2, setUseS2] = useState(false);
  const [inputError, setInputError] = useState('');
  const { project, projects, busy, loading, storageError, edit, execute } = workspace;

  const run = (id?: string) => execute((snapshot, signal, save) => runPipeline(snapshot, config, email, signal, save), id);

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic.trim()) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const prepare = button instanceof HTMLButtonElement && button.value === 'prepare';
    if (!prepare && !config.apiKey.trim()) {
      setInputError('请先在设置中填写所选后端的密钥或桥接令牌。');
      onSettings();
      return;
    }
    setInputError('');
    const next = newProject(topic, mode, { includeImports, useS2, imports: libraryImports });
    workspace.create(next);
    if (!prepare) void run(next.id);
  }

  function resume() {
    if (project?.stage !== undefined && project.stage <= 4 && !config.apiKey.trim()) {
      setInputError('请先配置 AI 后端，再继续项目。');
      onSettings();
      return;
    }
    setInputError('');
    void run();
  }

  function editKeyword(key: keyof KeywordSuggestion, text: string) {
    edit((current) => current.keywords ? {
      ...current,
      keywords: { ...current.keywords, [key]: Array.isArray(current.keywords[key]) ? text.split(/[,，]/) : text },
    } : current);
  }

  function editReview(current: Project, text: string) {
    const checked = verifyReview(text, screenedPapers(current));
    return {
      ...current,
      review: { ...checked, text,
        invalidNumbers: [...new Set([...(current.review?.invalidNumbers ?? []), ...checked.invalidNumbers])],
        unknownDois: [...new Set([...(current.review?.unknownDois ?? []), ...checked.unknownDois])],
      },
    };
  }

  const selected = project ? screenedPapers(project) : [];
  const paperIndex = new Map(project?.papers.map((paper) => [paper.id, paper]));
  const fallbackReview = project?.stage === 4 && project.status === 'failed';
  const recovered = project?.status === 'running' && !busy;
  const showReview = project?.review || fallbackReview;

  return <>
    <section className="panel pipeline-home" aria-labelledby="pipeline-title">
      <div>
        <h2 id="pipeline-title">一键综述</h2>
        <p className="help">从中英文检索到可编辑的综述和参考文献 · 当前 AI：{PROVIDERS[config.provider].label}</p>
      </div>
      {projects.length > 0 && <label className="field">历史项目
        <select value={project?.id ?? ''} disabled={busy} onChange={(event) => {
          workspace.select(event.target.value || null);
          setInputError('');
        }}>
          <option value="">新项目</option>
          {projects.map((item) => <option key={item.id} value={item.id}>
            {item.topic} · {item.status === 'done' ? '已完成' : STAGES[item.stage] ?? '待开始'}
          </option>)}
        </select>
      </label>}
      {!project && <form onSubmit={start}>
        <label className="field">论文课题
          <textarea className="composer" value={topic} onChange={(event) => setTopic(event.target.value)} required maxLength={1000} rows={2}
            placeholder="例如：不同吸收剂对胺法捕集 CO₂ 的影响" />
        </label>
        <div className="pipeline-options">
          <label className="field">运行方式
            <select value={mode} onChange={(event) => setMode(event.target.value as Project['mode'])}>
              <option value="auto">自动运行全部阶段</option>
              <option value="step">每阶段完成后暂停</option>
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={includeImports}
            onChange={(event) => setIncludeImports(event.target.checked)} />纳入已导入文献（{libraryImports.length} 篇）</label>
          <label className="check"><input type="checkbox" checked={useS2}
            onChange={(event) => setUseS2(event.target.checked)} />加搜 Semantic Scholar</label>
        </div>
        <div className="actions">
          <Button variant="primary" type="submit" disabled={loading || busy || Boolean(storageError)}>开始一键综述</Button>
          <Button type="submit" value="prepare" disabled={loading || busy || Boolean(storageError)}>仅建立项目</Button>
          <Button onClick={onImport}>导入已有文献</Button>
        </div>
      </form>}
      {loading && <p className="help" role="status">正在读取本机项目…</p>}
      {storageError && <p className="callout bad" role="alert">{storageError}</p>}
      {inputError && <p className="callout bad" role="alert">{inputError}</p>}
      {workspace.workError && <p className="callout bad" role="alert">{workspace.workError}</p>}
    </section>

    {project && <section className="panel pipeline-details" aria-labelledby="project-title">
      <h2 id="project-title">{project.topic}</h2>
      <div className="pipeline-options">
        <label className="field">运行方式
          <select value={project.mode} disabled={busy} onChange={(event) => {
            const mode = event.target.value as Project['mode'];
            edit((current) => ({ ...current, mode }));
          }}>
            <option value="auto">自动运行全部阶段</option>
            <option value="step">每阶段完成后暂停</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={project.includeImports} disabled={busy}
          onChange={(event) => edit((current) => ({ ...invalidateStages(current, 1), includeImports: event.target.checked }))} />
          纳入导入文献（{project.imports.length} 篇）</label>
        <label className="check"><input type="checkbox" checked={project.useS2} disabled={busy}
          onChange={(event) => edit((current) => ({ ...invalidateStages(current, 1), useS2: event.target.checked }))} />
          加搜 Semantic Scholar</label>
      </div>
      <ol className="pipeline-stages" aria-label="阶段进度">
        {STAGES.map((label, index) => {
          const status = index < project.stage ? '完成' : index > project.stage ? '待运行' :
            recovered ? '可恢复' : project.status === 'running' ? '进行中' : project.status === 'failed' ? '需处理' :
              project.status === 'cancelled' ? '已取消' : '待继续';
          return <li key={label} data-status={status}>
            <strong>{label}</strong><span>{status}</span>
          </li>;
        })}
      </ol>
      <p className="status-line" role="status">
        {recovered ? '上次页面关闭时任务中断，可从已保存的进度继续。' : project.progress}
      </p>
      {project.error && <p className="callout bad" role="alert">{project.error}</p>}
      <div className="actions">
        {busy ? <Button onClick={workspace.cancel}>取消当前任务</Button> : project.stage < STAGES.length &&
          <Button variant="primary" disabled={Boolean(storageError)} onClick={resume}>
            {project.stage === 0 && project.status === 'ready' ? '开始一键综述' :
              project.mode === 'step' && project.status === 'ready' ? '继续下一阶段' : '继续运行'}
          </Button>}
        <Button disabled={busy} onClick={onImport}>导入文献</Button>
        {project.imports.length > 0 && project.stage > 1 && project.includeImports &&
          <Button disabled={busy} onClick={() => edit((current) => invalidateStages(current, 1))}>重新检索并纳入导入文献</Button>}
      </div>

      {(project.keywords || project.stage === 1) && <details className="stage-output" open={project.stage === 1 && !busy}>
        <summary>检索词与查询</summary>
        <fieldset className="bare-fields" disabled={busy}>
          {project.keywords && <div className="stage-grid">{Object.entries(KEYWORD_FIELDS).map(([raw, label]) => {
            const key = raw as keyof KeywordSuggestion;
            const value = project.keywords?.[key] ?? '';
            return <label className="field" key={key}>{label}
              <input value={Array.isArray(value) ? value.join(',') : value} onChange={(event) => editKeyword(key, event.target.value)} />
            </label>;
          })}</div>}
          <label className="field">实际查询词（每行一条，最多 6 条）
            <textarea value={project.queries.join('\n')} rows={3} onChange={(event) => {
              const queries = event.target.value.split('\n');
              edit((current) => ({ ...invalidateStages(current, 1), queries }));
            }} />
          </label>
          {project.stage <= 1 && project.searchedQueries.length > 0 && <Button onClick={() => edit((current) => invalidateStages(current, 1))}>重查全部检索式</Button>}
        </fieldset>
      </details>}

      {project.papers.length > 0 && <details className="stage-output" open={project.stage === 2 && !busy}>
        <summary>检索题录 · {project.papers.length} 篇</summary>
        <p className="help">取消勾选可剔除候选文献。变更后需重新筛选和生成综述。</p>
        <div className="stage-records">
          {project.papers.map((paper) => <label className="check" key={paper.id}>
            <input type="checkbox" disabled={busy} checked={!project.excluded.includes(paper.id)} onChange={(event) => {
              const checked = event.target.checked;
              edit((current) => ({ ...invalidateStages(current, 2),
                excluded: checked ? current.excluded.filter((id) => id !== paper.id) : [...current.excluded, paper.id],
              }));
            }} />
            <span>{paper.title} <small>{paper.year ?? ''} · {paper.sources.join(' / ')}</small></span>
          </label>)}
        </div>
      </details>}
      {!!project.searchWarnings.length && <details className="callout warn">
        <summary>检索提示（{project.searchWarnings.length}）</summary>
        {project.searchWarnings.map((warning) => <p key={warning}>{warning}</p>)}
      </details>}

      {!!project.screening.length && <details className="stage-output" open={project.stage === 3 && !busy}>
        <summary>筛选与排序 · 已纳入 {selected.length}/{SELECT_LIMIT} 篇</summary>
        <div className="stage-records">
          {project.screening.map((row) => {
            const paper = paperIndex.get(row.paperId);
            if (!paper) return null;
            return <article className="stage-record" key={row.paperId}>
              <label className="check">
                <input type="checkbox" checked={row.selected} disabled={busy || project.stage < 3 || (!row.selected && selected.length >= SELECT_LIMIT)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    edit((current) => ({ ...invalidateStages(current, 3),
                      screening: current.screening.map((item) => item.paperId === row.paperId ? { ...item, selected: checked } : item) }));
                  }} />
                <span>{paper.title} <small>{paper.year ?? ''} · {row.score}/100</small></span>
              </label>
              <label className="field">筛选理由
                <input value={row.reason} disabled={busy} onChange={(event) => {
                  const reason = event.target.value;
                  edit((current) => ({ ...current, screening: current.screening.map((item) =>
                    item.paperId === row.paperId ? { ...item, reason } : item) }));
                }} />
              </label>
              {paper.doi && <a href={`https://doi.org/${encodeURI(paper.doi)}`} target="_blank" rel="noreferrer">{paper.doi}</a>}
              {paper.abstract && <details><summary>原摘要</summary><p>{paper.abstract}</p></details>}
            </article>;
          })}
        </div>
      </details>}

      {!!Object.keys(project.summaries).length && <details className="stage-output" open={project.stage === 4 && !busy && !fallbackReview}>
        <summary>结构化总结 · {Object.keys(project.summaries).length} 篇</summary>
        {selected.flatMap((paper) => {
          const summary = project.summaries[paper.id];
          return summary ? [<details className="stage-record" key={paper.id}>
            <summary>{paper.title}</summary>
            {summary.caveat && <p className="help">{summary.caveat}</p>}
            {Object.entries(SUMMARY_FIELDS).map(([field, label]) => {
              const key = field as keyof typeof SUMMARY_FIELDS;
              return <label className="field" key={field}>{label}
                <textarea rows={2} disabled={busy || (summary.noAbstract && (key === 'method' || key === 'findings'))}
                  value={summary[key]} onChange={(event) => {
                    const value = event.target.value;
                    edit((current) => ({ ...invalidateStages(current, 4),
                      summaries: { ...current.summaries, [paper.id]: { ...summary, [key]: value } },
                    }));
                  }} />
              </label>;
            })}
            <Button onClick={() => onSave(paper, summary)}>保存到阅读清单</Button>
          </details>] : [];
        })}
      </details>}

      {showReview && <div className="stage-output">
        <label className="field">综述 Markdown
          <textarea className="draft-editor" value={project.review?.text ?? ''} rows={14} disabled={busy}
            onChange={(event) => edit((current) => editReview(current, event.target.value))} />
        </label>
        <div className="actions">
          <Button disabled={busy} onClick={() => edit((current) => current.review
            ? { ...current, review: { ...current.review, text: verifyReview(current.review.text, screenedPapers(current)).text } }
            : current)}>清理无法对应的引用</Button>
          <Button disabled={busy} onClick={() => edit((current) => invalidateStages(current, 4))}>重新生成综述</Button>
        </div>
        {!!project.review?.invalidNumbers.length && <p className="callout warn">无法对应的编号（导出时移除） {project.review.invalidNumbers.map((n) => `[${n}]`).join(' ')}</p>}
        {!!project.review?.unknownDois.length && <p className="callout warn">无法对应的 DOI（导出时移除） {project.review.unknownDois.join('、')}</p>}
      </div>}

      {project.stage >= 5 && <details className="stage-output" open={project.stage === 6 && !busy}>
        <summary>开放获取链接</summary>
        <p className="help">可编辑 PDF 地址。使用 DOI 查询时，在设置里填写联系邮箱。</p>
        <ul className="oa-list">{selected.map((paper) => <li key={paper.id}>
          <span>{paper.title}</span>
          <div className="link-row">
            {paper.pdfUrl && <a href={paper.pdfUrl} target="_blank" rel="noreferrer">开放 PDF</a>}
            {paper.oaUrl && <a href={paper.oaUrl} target="_blank" rel="noreferrer">开放版本页面</a>}
            <small>{project.oa[paper.id]?.message}</small>
          </div>
          <label className="field">PDF 地址
            <input type="url" disabled={busy} defaultValue={paper.pdfUrl ?? ''} key={paper.pdfUrl ?? ''}
              onBlur={(event) => {
                const url = event.target.value.trim();
                const pdfUrl = safeHttpUrl(url);
                if (url && !pdfUrl) {
                  event.target.value = paper.pdfUrl ?? '';
                  return;
                }
                if (pdfUrl === (paper.pdfUrl ?? null)) return;
                edit((current) => ({ ...current, papers: current.papers.map((entry) => entry.id === paper.id
                  ? { ...entry, pdfUrl, isOpenAccess: Boolean(pdfUrl || entry.oaUrl) } : entry) }));
              }} />
          </label>
        </li>)}</ul>
        <Button disabled={busy} onClick={() => edit((current) => ({ ...invalidateStages(current, 5),
          oa: Object.fromEntries(Object.entries(current.oa).filter(([, status]) => !status.failed)),
        }))}>补查未完成的 DOI</Button>
      </details>}

      {project.stage >= 6 && !busy && <div className="stage-output">
        <h3>下载资料</h3>
        <details>
          <summary>参考文献编号 · {projectReferences(project).length} 篇</summary>
          <pre className="mono-box">{formatGbtList(projectReferences(project))}</pre>
        </details>
        <ProjectExports project={project} />
      </div>}
    </section>}
  </>;
}
