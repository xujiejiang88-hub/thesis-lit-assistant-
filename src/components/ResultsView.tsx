import { useState } from 'react';
import type { useProjects } from '../hooks/useProjects';
import { matchResults } from '../lib/matcher';
import { projectReferences } from '../lib/pipelineModel';
import type { LlmConfig } from '../lib/providers';
import { loadMaterial } from '../lib/resultFiles';
import { claimCitation, cleanResultsText, type ResultMaterial } from '../lib/resultsModel';
import { Button } from './Button';
import { ProjectExports } from './ProjectExports';

interface Props {
  workspace: ReturnType<typeof useProjects>;
  config: LlmConfig;
  email: string;
  onProject: () => void;
  onSettings: () => void;
}

export function ResultsView({ workspace, config, email, onProject, onSettings }: Props) {
  const { project, busy, edit, execute } = workspace;
  const [progress, setProgress] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  if (!project) return <section className="panel">
    <h2>我的成果</h2><p>先建立或打开一个项目，成果和匹配到的文献将保存在该项目中。</p>
    <div className="actions"><Button variant="primary" onClick={onProject}>打开一键综述</Button></div>
  </section>;
  const references = projectReferences(project);
  const vision = config.vision && config.provider !== 'bridge';
  const hasDraft = Boolean(project.results);

  async function addFiles(files: File[]) {
    setLoading(true);
    setNotice('');
    const items: ResultMaterial[] = [];
    const errors: string[] = [];
    for (const file of files.slice(0, 12)) {
      try {
        items.push(await loadMaterial(file));
      } catch (error) {
        errors.push(`${file.name} · ${error instanceof Error ? error.message : '读取失败'}`);
      }
    }
    if (files.length > 12) errors.push('一次最多读取 12 个文件，请分批添加。');
    edit((current) => ({ ...current, materials: [...current.materials, ...items] }));
    setNotice(errors.join('\n'));
    setLoading(false);
  }

  async function run() {
    if (!config.apiKey.trim()) {
      setNotice('请先配置 AI 后端。');
      onSettings();
      return;
    }
    setNotice('');
    setProgress('');
    await execute(async (current, signal, save) => {
      const output = await matchResults(current, config, email, signal, setProgress);
      signal.throwIfAborted();
      await save({ ...current, ...output });
      setNotice('成果草稿和参考文献已保存。');
    });
  }

  return <>
    <section className="panel pipeline-details" aria-labelledby="materials-title">
      <h2 id="materials-title">我的成果</h2>
      <p className="help">{project.topic}</p>
      <p className="help">上传表格、图或草稿，整理关键发现和结果，并为讨论论断匹配项目文献。运行时会把材料发给设置中选定的 AI 后端。</p>
      <label className="field">添加 CSV、XLSX、DOCX、MD、TXT 或图片
        <input type="file" multiple accept=".csv,.xlsx,.docx,.md,.txt,image/png,image/jpeg,image/webp,image/gif"
          disabled={busy || loading} onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length) void addFiles(files);
          }} />
      </label>
      <div className="actions"><Button disabled={busy || loading} onClick={() => edit((current) => ({
        ...current, materials: [...current.materials, { id: crypto.randomUUID(), name: '手填研究笔记', text: '' }],
      }))}>添加研究笔记</Button></div>
      {loading && <p role="status">正在读取文件…</p>}
      {project.materials.map((item) => <article key={item.id} className="stage-record">
        <h3>{item.name}</h3>
        {item.warning && <p className="callout warn">{item.warning}</p>}
        {item.image && <img className="figure-preview" src={item.image} alt={item.text || item.name} />}
        <label className="field">{item.image ? (vision ? '图片说明（可选）' : '图片说明（当前模型只接收文字，必填）') : '材料文字'}
          <textarea value={item.text} rows={item.image ? 2 : 4} disabled={busy || loading} onChange={(event) => {
            const text = event.target.value;
            edit((current) => ({ ...current, materials: current.materials.map((other) => other.id === item.id ? { ...other, text } : other) }));
          }} />
        </label>
        <Button disabled={busy || loading} onClick={() => edit((current) => ({
          ...current, materials: current.materials.filter((other) => other.id !== item.id),
        }))}>移除材料</Button>
      </article>)}
      <div className="actions">
        <Button variant="primary" disabled={busy || loading || !project.materials.some((item) => item.image || item.text.trim())}
          onClick={() => void run()}>{hasDraft ? '重新整理并匹配' : '整理成果并匹配文献'}</Button>
        {busy && <Button onClick={workspace.cancel}>取消当前任务</Button>}
      </div>
      {busy && progress && <p role="status">{progress}</p>}
      {notice && <p className="callout pre-lines" role="status">{notice}</p>}
      {(workspace.workError || workspace.storageError) && <p className="callout bad" role="alert">{workspace.workError || workspace.storageError}</p>}
    </section>
    {project.results && <section className="panel pipeline-details" aria-labelledby="results-draft-title">
      <h2 id="results-draft-title">结果与讨论草稿</h2>
      <div className="stage-grid">
        <div><h3>关键发现</h3><ul>{project.results.findings.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
        {!!project.results.tables.length && <div><h3>数据表摘要</h3><ul>{project.results.tables.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
      </div>
      <label className="field">结果正文（空行分段）
        <textarea disabled={busy} rows={7} value={project.results.results.join('\n\n')} onChange={(event) => {
          const results = event.target.value.split('\n\n');
          edit((current) => current.results ? { ...current, results: { ...current.results, results } } : current);
        }} />
      </label>
      <h3>讨论与文献证据</h3>
      {project.results.claims.map((claim, index) => {
        const citation = claimCitation(claim, references);
        return <article className="stage-record" key={index}>
          <h4>{claim.statement}</h4>
          <p className="pre-lines">{cleanResultsText(claim.paragraph)}</p>
          <p className={citation.matches.some((item) => item.relation === 'supports') ? 'callout' : 'callout warn'}>{citation.placement}</p>
          {citation.matches.map((match) => {
            const paper = references[match.number - 1];
            return <details key={match.paperId}>
              <summary>[{match.number}] {paper?.title}</summary>
              <blockquote>{match.quote}</blockquote>
              <p className="help">{match.reason}</p>
              {paper?.doi && <a href={`https://doi.org/${encodeURI(paper.doi)}`} target="_blank" rel="noreferrer">{paper.doi}</a>}
            </details>;
          })}
        </article>;
      })}
      {!!project.results.warnings.length && <details className="callout warn">
        <summary>补充检索提示</summary>
        {project.results.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
      </details>}
      <ProjectExports project={project} resultsOnly />
    </section>}
  </>;
}
