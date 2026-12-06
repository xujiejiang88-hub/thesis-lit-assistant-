import type { Paper, PaperSummary } from '../types';
import { Button } from './Button';
import { Dialog } from './Dialog';

interface SummaryDialogProps {
  paper: Paper;
  summary: PaperSummary | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  onSave: () => void;
  saved: boolean;
}

export function SummaryDialog({ paper, summary, loading, error, onClose, onRetry, onSave, saved }: SummaryDialogProps) {
  return (
    <Dialog title="文献总结" onClose={onClose}>
      <p className="paper-title">{paper.title}</p>
      <p className="help">总结只依据这条记录返回的题录和摘要，可能有错，写进论文前请核对原文。</p>
      {loading ? <p className="callout">正在生成中文总结…</p> : null}
      {error ? (
        <p className="callout bad" role="alert">
          {error}
        </p>
      ) : null}
      {summary?.caveat ? <p className="callout warn">{summary.caveat}</p> : null}
      {summary ? (
        <dl className="summary">
          <dt>研究问题</dt>
          <dd>{summary.question}</dd>
          <dt>方法</dt>
          <dd>{summary.method}</dd>
          <dt>主要发现</dt>
          <dd>{summary.findings}</dd>
          <dt>与课题的关系</dt>
          <dd>{summary.relevance}</dd>
        </dl>
      ) : null}
      <div className="actions">
        <Button onClick={onRetry} disabled={loading}>
          重新生成
        </Button>
        <Button variant="primary" onClick={onSave} disabled={saved}>
          {saved ? '已在阅读清单' : '连同总结加入阅读清单'}
        </Button>
      </div>
    </Dialog>
  );
}
