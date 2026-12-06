import { useState, type ChangeEvent } from 'react';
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
  const [pendingId, setPendingId] = useState<string | null>(null);
  const papers = items.map((item) => item.paper);

  async function copyAll(kind: 'gbt' | 'bib') {
    const text = kind === 'gbt' ? formatGbtList(papers) : formatBibTeXList(papers);
    try {
      await copyText(text);
      onNotice(kind === 'gbt' ? '已复制 GB/T 7714' : '已复制 BibTeX');
    } catch {
      onNotice('复制失败，请检查浏览器权限。');
    }
  }

  function download(kind: 'gbt' | 'bib' | 'json') {
    if (kind === 'json') {
      downloadText('reading-list.json', onExportJson(), 'application/json;charset=utf-8');
      onNotice('已下载 reading-list.json');
      return;
    }
    if (kind === 'gbt') {
      downloadText('gbt7714-references.txt', formatGbtList(papers), 'text/plain;charset=utf-8');
      onNotice('已下载 gbt7714-references.txt');
      return;
    }
    downloadText('references.bib', formatBibTeXList(papers), 'application/x-bibtex;charset=utf-8');
    onNotice('已下载 references.bib');
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      onNotice('文件超过 2 MB，已取消导入。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = onImport(JSON.parse(String(reader.result)));
        onNotice(`导入 ${parsed.items.length} 篇，跳过 ${parsed.rejected} 条无法识别的记录。`);
      } catch {
        onNotice('这不是可识别的阅读清单 JSON。');
      }
    };
    reader.readAsText(file);
  }

  return (
    <section className="panel library" aria-labelledby="library-title">
      <div className="keyword-head">
        <div>
          <p className="panel-kicker">阅读清单</p>
          <h2 id="library-title">已保存 {items.length} 篇</h2>
        </div>
        <div className="actions">
          <Button onClick={() => void copyAll('gbt')} disabled={items.length === 0}>
            复制 GB/T 7714
          </Button>
          <Button onClick={() => void copyAll('bib')} disabled={items.length === 0}>
            复制 BibTeX
          </Button>
          <Button onClick={() => download('gbt')} disabled={items.length === 0}>
            下载 .txt
          </Button>
          <Button onClick={() => download('bib')} disabled={items.length === 0}>
            下载 .bib
          </Button>
          <Button onClick={() => downloadText('references.ris', formatRis(papers), 'text/plain;charset=utf-8')} disabled={!papers.length}>
            下载 RIS
          </Button>
          <Button onClick={() => download('json')} disabled={items.length === 0}>
            导出 JSON
          </Button>
          <label className="btn ghost">
            导入 JSON
            <input className="sr-only" type="file" accept="application/json,.json" onChange={onFile} />
          </label>
        </div>
      </div>
      <p className="help">笔记、标签和总结保存在这台浏览器的 localStorage。导出的 JSON 不含 API 密钥。</p>
      {storageError ? (
        <p className="callout bad" role="alert">
          {storageError}
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="empty">
          <p>阅读清单是空的。</p>
          <p className="help">在检索结果里把文献加进来，就可以写笔记、打标签，并一次导出参考文献。</p>
        </div>
      ) : null}
      <div className="library-list">
        {items.map((item, index) => (
          <article key={item.id} className="paper">
            <h3 className="paper-title">
              {index + 1}. {item.paper.title}
            </h3>
            <p className="meta">
              <span>{item.paper.year ?? '年份不详'}</span>
              <span>{item.paper.venue || '来源不详'}</span>
              <span>{formatWhen(item.addedAt)}</span>
            </p>
            <p className="doi">{formatGbt7714(item.paper)}</p>
            {item.summary ? (
              <details className="abstract">
                <summary>已保存的 AI 总结{item.summary.noAbstract ? '（无摘要）' : ''}</summary>
                {item.summary.caveat ? <p className="callout warn">{item.summary.caveat}</p> : null}
                <p>研究问题：{item.summary.question}</p>
                <p>方法：{item.summary.method}</p>
                <p>主要发现：{item.summary.findings}</p>
                <p>与课题的关系：{item.summary.relevance}</p>
              </details>
            ) : null}
            <div className="field">
              <label htmlFor={`tags-${item.id}`}>标签</label>
              <TagField id={`tags-${item.id}`} tags={item.tags} onCommit={(tags) => onUpdate(item.id, { tags })} />
            </div>
            <div className="field">
              <label htmlFor={`notes-${item.id}`}>笔记</label>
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
                  <Button variant="danger" onClick={() => { onRemove(item.id); setPendingId(null); }}>
                    确认移除
                  </Button>
                  <Button onClick={() => setPendingId(null)}>取消</Button>
                </>
              ) : (
                <Button onClick={() => setPendingId(item.id)}>移除</Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function TagField({ id, tags, onCommit }: { id: string; tags: string[]; onCommit: (tags: string[]) => void }) {
  const [text, setText] = useState(tags.join(', '));
  return (
    <input
      id={id}
      value={text}
      placeholder="用逗号分隔，例如 正极, NCM"
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onCommit(splitTags(text))}
    />
  );
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '日期不详';
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
