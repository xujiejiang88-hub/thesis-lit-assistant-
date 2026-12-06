import type { Paper } from '../types';
import { safeHttpUrl } from '../lib/text';
import { Button } from './Button';

interface PaperCardProps {
  paper: Paper;
  index: number;
  selected: boolean;
  saved: boolean;
  onToggle: (paper: Paper) => void;
  onSummarize: (paper: Paper) => void;
  onSave: (paper: Paper) => void;
  onCopyGbt: (paper: Paper) => void;
  onCopyBib: (paper: Paper) => void;
}

function authorLine(paper: Paper): string {
  const names = paper.authors.map((author) => author.displayName).filter(Boolean);
  if (names.length === 0) return '作者不详';
  if (names.length <= 6) return names.join(', ');
  return `${names.slice(0, 6).join(', ')} 等`;
}

function doiHref(doi: string): string {
  return `https://doi.org/${encodeURI(doi)}`;
}

const SOURCE_LABEL = {
  imported: '已导入',
  openalex: 'OpenAlex',
  crossref: 'Crossref',
  semanticscholar: 'Semantic Scholar',
} as const;

export function PaperCard({
  paper,
  index,
  selected,
  saved,
  onToggle,
  onSummarize,
  onSave,
  onCopyGbt,
  onCopyBib,
}: PaperCardProps) {
  const oaUrl = safeHttpUrl(paper.oaUrl);
  const checkboxId = `select-${paper.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  return (
    <article className={selected ? 'paper selected' : 'paper'}>
      <div className="paper-head">
        <input
          id={checkboxId}
          type="checkbox"
          checked={selected}
          onChange={() => onToggle(paper)}
        />
        <div>
          <label htmlFor={checkboxId} className="paper-title">
            {index}. {paper.title}
          </label>
          <p className="meta">{authorLine(paper)}</p>
          <p className="meta">
            <span>{paper.year ?? '年份不详'}</span>
            <span>{paper.venue || '来源不详'}</span>
            <span>{paper.citations == null ? '被引不详' : `被引 ${paper.citations}`}</span>
          </p>
          <div className="badges">
            {paper.sources.map((source) => (
              <span className="badge" key={source}>
                {SOURCE_LABEL[source]}
              </span>
            ))}
            {paper.language === 'zh' ? <span className="badge zh">中文</span> : null}
            {paper.isOpenAccess ? <span className="badge oa">开放获取</span> : null}
          </div>
        </div>
      </div>
      {paper.abstract ? (
        <details className="abstract">
          <summary>摘要</summary>
          <p>{paper.abstract}</p>
        </details>
      ) : (
        <p className="help">该记录没有摘要。</p>
      )}
      <div className="link-row">
        {paper.doi ? (
          <a href={doiHref(paper.doi)} target="_blank" rel="noreferrer">
            DOI {paper.doi}
          </a>
        ) : (
          <span className="help">无 DOI</span>
        )}
        {oaUrl ? (
          <a href={oaUrl} target="_blank" rel="noreferrer">
            开放获取全文
          </a>
        ) : null}
      </div>
      <div className="actions">
        <Button variant="primary" onClick={() => onSummarize(paper)}>
          AI 总结
        </Button>
        <Button onClick={() => onSave(paper)} disabled={saved}>
          {saved ? '已在阅读清单' : '加入阅读清单'}
        </Button>
        <Button onClick={() => onCopyGbt(paper)}>复制 GB/T 7714</Button>
        <Button onClick={() => onCopyBib(paper)}>复制 BibTeX</Button>
      </div>
    </article>
  );
}
