import { useState } from 'react';
import { downloadBlob, downloadText } from '../lib/download';
import { discussionMarkdown, markdownDocx, projectTextFiles, projectZip, reviewMarkdown } from '../lib/projectExport';
import type { Project } from '../lib/pipelineModel';
import { Button } from './Button';

const LABELS: Record<string, string> = {
  'review.md': '综述 .md', 'review.docx': '综述 .docx', 'references-gbt7714.txt': 'GB/T .txt',
  'references.bib': 'BibTeX .bib', 'references.ris': 'RIS .ris', 'reading-list.json': '阅读清单 .json',
  'results-discussion.md': '成果 .md', 'results-discussion.docx': '成果 .docx',
};

export function ProjectExports({ project, resultsOnly = false }: { project: Project; resultsOnly?: boolean }) {
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState('');
  const files = resultsOnly ? ['results-discussion.md', 'results-discussion.docx'] : [
    ...(project.review?.text.trim() ? ['review.md', 'review.docx'] : []),
    ...(project.results ? ['results-discussion.md', 'results-discussion.docx'] : []),
    'references-gbt7714.txt', 'references.bib', 'references.ris', 'reading-list.json', '项目资料包.zip',
  ];

  async function download(name: string) {
    setPending(name);
    setNotice('');
    try {
      if (name.endsWith('.zip')) downloadBlob(name, await projectZip(project));
      else if (name.endsWith('.docx')) {
        downloadBlob(name, await markdownDocx(resultsOnly || name.startsWith('results') ? discussionMarkdown(project) : reviewMarkdown(project)));
      } else {
        const body = projectTextFiles(project)[name];
        if (body !== undefined) downloadText(name, body, name.endsWith('.json') ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8');
      }
    } catch (error) {
      setNotice(`下载生成失败 · ${error instanceof Error ? error.message : '请重试'}`);
    } finally {
      setPending('');
    }
  }

  return <>
    <div className="actions">
      {files.map((name) => <Button key={name} disabled={Boolean(pending)} variant={name.endsWith('.zip') ? 'primary' : 'ghost'}
        onClick={() => void download(name)}>{pending === name ? '正在生成…' : LABELS[name] ?? name}</Button>)}
    </div>
    {notice && <p className="callout bad" role="alert">{notice}</p>}
  </>;
}
