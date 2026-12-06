import { outlineToPlainText, type LiteratureOutline } from '../lib/citations';
import { copyText } from '../lib/download';
import { formatGbt7714, formatGbtList } from '../lib/gbt7714';
import type { Paper } from '../types';
import { Button } from './Button';

interface OutlinePanelProps {
  selected: Paper[];
  pageCount: number;
  outline: LiteratureOutline | null;
  outlinePapers: Paper[];
  stale: boolean;
  loading: boolean;
  error: string | null;
  onGenerateSelected: () => void;
  onGeneratePage: () => void;
  onClearSelection: () => void;
  onExportGbt: () => void;
  onExportBib: () => void;
  onCopyGbt: () => void;
  onCopyBib: () => void;
  onSaveSelected: () => void;
  onNotice: (message: string) => void;
}

export function OutlinePanel({
  selected,
  pageCount,
  outline,
  outlinePapers,
  stale,
  loading,
  error,
  onGenerateSelected,
  onGeneratePage,
  onClearSelection,
  onExportGbt,
  onExportBib,
  onCopyGbt,
  onCopyBib,
  onSaveSelected,
  onNotice,
}: OutlinePanelProps) {
  const exportLabel = selected.length > 0 ? `已选 ${selected.length} 篇` : pageCount > 0 ? '本页' : '无文献';

  async function copyOutline() {
    if (!outline) return;
    try {
      await copyText(outlineToPlainText(outline, formatGbtList(outlinePapers)));
      onNotice('已复制综述提纲和真实参考文献');
    } catch {
      onNotice('复制失败，请检查浏览器权限。');
    }
  }

  return (
    <aside className="side panel" aria-label="提纲与导出">
      <p className="panel-kicker">03 · 提纲与导出</p>
      <h2>{selected.length > 0 ? `已选 ${selected.length} 篇` : '尚未勾选'}</h2>
      <p className="help">
        综述提纲只会引用这次送给模型的文献。模型若写出不存在的编号，页面会删掉，并在下面用真实记录重排参考文献。
      </p>
      {selected.length > 0 ? (
        <ol className="pick-list">
          {selected.slice(0, 8).map((paper) => (
            <li key={paper.id}>{paper.title}</li>
          ))}
        </ol>
      ) : null}
      {selected.length > 8 ? <p className="help">还有 {selected.length - 8} 篇已选。</p> : null}
      <div className="actions stack">
        <Button variant="primary" onClick={onGenerateSelected} disabled={selected.length === 0 || loading}>
          {loading ? '正在生成提纲…' : '根据已选文献生成提纲'}
        </Button>
        <Button onClick={onGeneratePage} disabled={pageCount === 0 || loading}>
          用本页前 12 篇
        </Button>
        <Button onClick={onSaveSelected} disabled={selected.length === 0}>
          已选加入阅读清单
        </Button>
        <Button onClick={onClearSelection} disabled={selected.length === 0}>
          清除已选
        </Button>
      </div>
      <div className="actions">
        <Button onClick={onCopyGbt} disabled={selected.length === 0 && pageCount === 0}>
          复制 GB/T（{exportLabel}）
        </Button>
        <Button onClick={onCopyBib} disabled={selected.length === 0 && pageCount === 0}>
          复制 BibTeX
        </Button>
        <Button onClick={onExportGbt} disabled={selected.length === 0 && pageCount === 0}>
          下载 .txt
        </Button>
        <Button onClick={onExportBib} disabled={selected.length === 0 && pageCount === 0}>
          下载 .bib
        </Button>
      </div>
      {error ? (
        <p className="callout bad" role="alert">
          {error}
        </p>
      ) : null}
      {stale ? <p className="callout warn">已选文献变了。下面的提纲仍对应生成时的那一批，需要的话请重新生成。</p> : null}
      {outline ? (
        <div className="outline">
          <h3>{outline.title}</h3>
          {outline.usedFallbackText ? (
            <p className="callout warn">模型没有按约定的结构返回，下面是清理过引用编号后的原文。</p>
          ) : null}
          {outline.invalidNumbers.length > 0 ? (
            <p className="callout warn" role="status">
              已去掉无法对应到所选文献的引用编号：{outline.invalidNumbers.map((num) => `[${num}]`).join('、')}。
            </p>
          ) : null}
          {outline.unknownDois.length > 0 ? (
            <p className="callout warn" role="status">
              提纲里出现了所选文献之外的 DOI，请不要写进论文：{outline.unknownDois.join('，')}。
            </p>
          ) : null}
          {outline.sections.map((section, index) => (
            <section key={`${section.heading}-${index}`}>
              <h4>{section.heading}</h4>
              <ul>
                {section.bullets.map((bullet, bulletIndex) => (
                  <li key={`${bulletIndex}-${bullet.slice(0, 24)}`}>{bullet}</li>
                ))}
              </ul>
            </section>
          ))}
          <div className="actions">
            <Button onClick={() => void copyOutline()}>复制提纲</Button>
          </div>
          <h4>参考文献（程序根据检索结果生成）</h4>
          <ol className="ref-list">
            {outlinePapers.map((paper) => (
              <li key={paper.id}>{formatGbt7714(paper)}</li>
            ))}
          </ol>
        </div>
      ) : null}
    </aside>
  );
}
