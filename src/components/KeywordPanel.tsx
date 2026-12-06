import { copyText } from '../lib/download';
import type { KeywordSuggestion } from '../types';
import { Button } from './Button';

interface KeywordPanelProps {
  suggestion: KeywordSuggestion;
  stale: boolean;
  model: string;
  onUse: (value: string) => void;
  onNotice: (message: string) => void;
}

export function KeywordPanel({ suggestion, stale, model, onUse, onNotice }: KeywordPanelProps) {
  async function copy(value: string, label: string) {
    if (!value) return;
    try {
      await copyText(value);
      onNotice(`已复制${label}`);
    } catch {
      onNotice('复制失败，请检查浏览器权限。');
    }
  }

  return (
    <div className="keywords">
      <div className="keyword-head">
        <h3>检索词建议</h3>
        <p className="help">模型 {model}。布尔检索式可复制到 Web of Science、Scopus 或知网；下面的检索走 OpenAlex 与 Crossref。</p>
      </div>
      {stale ? <p className="callout warn">课题已经改过，这些检索词还是上一次生成的。</p> : null}
      <div className="keyword-grid">
        <KeywordGroup title="英文关键词" words={suggestion.englishKeywords} onUse={onUse} />
        <KeywordGroup title="中文关键词" words={suggestion.chineseKeywords} onUse={onUse} />
      </div>
      <QueryBlock
        label="英文布尔检索式"
        value={suggestion.booleanQueryEn}
        onCopy={() => void copy(suggestion.booleanQueryEn, '英文检索式')}
      />
      <QueryBlock
        label="中文检索式"
        value={suggestion.booleanQueryZh}
        onCopy={() => void copy(suggestion.booleanQueryZh, '中文检索式')}
      />
      <div className="actions">
        <Button variant="primary" onClick={() => onUse(suggestion.suggestedQuery)} disabled={!suggestion.suggestedQuery}>
          用建议的英文检索词
        </Button>
      </div>
    </div>
  );
}

function KeywordGroup({ title, words, onUse }: { title: string; words: string[]; onUse: (value: string) => void }) {
  return (
    <div>
      <h4>{title}</h4>
      {words.length === 0 ? <p className="help">没有返回这一组。</p> : null}
      <div className="chips">
        {words.map((word, index) => (
          <button key={`${word}-${index}`} type="button" className="chip" onClick={() => onUse(word)}>
            {word}
          </button>
        ))}
      </div>
    </div>
  );
}

function QueryBlock({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <div className="keyword-block">
      <div className="keyword-head">
        <h4>{label}</h4>
        <Button onClick={onCopy} disabled={!value}>
          复制
        </Button>
      </div>
      <p className="mono-box">{value || '（空）'}</p>
    </div>
  );
}
