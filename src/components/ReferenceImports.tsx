import { useRef, useState } from 'react';
import { parseDoiList, resolveDois } from '../lib/doiList';
import { decodeReferenceText, parseEndNoteXml, parseTaggedReferences } from '../lib/referenceImport';
import type { Paper } from '../types';
import { Button } from './Button';

interface Props {
  email: string;
  projectName?: string;
  disabled: boolean;
  onImport: (papers: Paper[]) => void;
}

export function ReferenceImports({ email, projectName, disabled, onImport }: Props) {
  const [text, setText] = useState('');
  const [progress, setProgress] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);

  function importTagged(raw: string) {
    const report = /^\s*(?:<\?xml\b|<xml\b|<records\b)/i.test(raw) ? parseEndNoteXml(raw) : parseTaggedReferences(raw);
    if (report.papers.length) onImport(report.papers);
    setProgress(report.papers.length ? `已读取 ${report.papers.length} 篇题录，跳过 ${report.rejected} 条缺少题名的记录。`
      : '未识别到题录。请导出 RIS、EndNote、NoteExpress 或 RefWorks 题录；DOI 列表请使用下方按钮。');
  }

  async function load(file: File) {
    setLoading(true);
    setFailures([]);
    setProgress('');
    try {
      if (file.size > 5_000_000) throw new Error('题录文件超过 5 MB，请分批导出。');
      const content = decodeReferenceText(await file.arrayBuffer());
      const doiList = parseDoiList(content);
      if (/\.txt$/i.test(file.name) && doiList.dois.length > 0 && doiList.dois.length >= doiList.rejected.length) {
        setText(content);
        setProgress('已载入 DOI 列表。点击「解析 DOI」从 Crossref 查找题录。');
      } else {
        importTagged(content);
      }
    } catch (error) {
      setProgress(error instanceof Error ? error.message : '读取题录失败。');
    } finally {
      setLoading(false);
    }
  }

  async function resolve() {
    if (controller.current) return;
    const parsed = parseDoiList(text);
    setFailures(parsed.rejected.map((item) => `无法识别 DOI · ${item}`));
    if (!parsed.dois.length || parsed.dois.length > 150) {
      setProgress(parsed.dois.length ? '一次最多解析 150 个 DOI，请分批粘贴。' : '请填写有效 DOI。');
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setProgress(`正在解析 0/${parsed.dois.length}`);
    try {
      const result = await resolveDois(parsed.dois, email, abort.signal, (count) => setProgress(`正在解析 ${count}/${parsed.dois.length}`));
      if (result.papers.length) onImport(result.papers);
      setFailures([...parsed.rejected.map((item) => `无法识别 DOI · ${item}`), ...result.failures]);
      setProgress(`已导入 ${result.papers.length} 篇，${result.failures.length} 个 DOI 查询失败。`);
    } catch (error) {
      setProgress(abort.signal.aborted ? '已取消 DOI 批次。' : error instanceof Error ? error.message : '解析失败。');
    } finally {
      controller.current = null;
      setLoading(false);
    }
  }

  return <section className="panel pipeline-details" aria-labelledby="import-title">
    <h2 id="import-title">导入文献</h2>
    <p className="help">{projectName ? `题录将加入阅读清单与项目「${projectName}」。` : '题录将加入阅读清单，新建综述项目时可纳入。'}</p>
    <label className="field">上传题录文件（RIS、ENW、XML、NET 或 TXT）
      <input type="file" accept=".ris,.enw,.xml,.net,.txt" disabled={disabled || loading} onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void load(file);
      }} />
    </label>
    <label className="field">粘贴 DOI 列表或带标签的题录
      <textarea value={text} disabled={disabled || loading} rows={4} onChange={(event) => setText(event.target.value)} />
    </label>
    <div className="actions">
      <Button disabled={disabled || loading || !text.trim()} onClick={() => void resolve()}>解析 DOI</Button>
      <Button disabled={disabled || loading || !text.trim()} onClick={() => {
        setFailures([]);
        try { importTagged(text); } catch (error) {
          setProgress(error instanceof Error ? error.message : '题录无法解析。');
        }
      }}>解析带标签题录</Button>
      {controller.current && <Button onClick={() => controller.current?.abort()}>取消解析</Button>}
    </div>
    {progress && <p className="callout" role="status">{progress}</p>}
    {!!failures.length && <details className="callout warn" open>
      <summary>失败明细（{failures.length}）</summary>
      <ul>{failures.map((failure, index) => <li key={index}>{failure}</li>)}</ul>
    </details>}
  </section>;
}
