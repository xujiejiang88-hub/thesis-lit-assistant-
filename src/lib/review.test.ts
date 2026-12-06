import { describe, expect, it } from 'vitest';
import { parseTaggedReferences } from './referenceImport';
import { reviewFromJson, verifyReview } from './review';
import { checkMatches, claimCitation, parseResults, resultsMarkdown, summarizeEvidenceGate, UNSUPPORTED } from './resultsModel';

const papers = parseTaggedReferences(`TY  - JOUR
TI  - Record A
DO  - 10.1000/one
AB  - Measured uptake increased with the concentration of the adsorbent under the stated conditions.
ER  -
TY  - JOUR
TI  - Record B
DO  - 10.1000/two
AB  - Uptake decreased at high concentration for all tested samples.
ER  -`).papers;

describe('record-backed review and discussion', () => {
  it('checks individual and grouped citations, cleans unknown DOI and ignores a model bibliography', () => {
    const result = verifyReview('# 综述\n## 现状\n结果 [1–3]，［0002］，[9999] 和 10.1000/fake。\n## 参考文献\n[2] Invented\n## 展望\n见[2](https://fake.org)', papers);
    expect(result.invalidNumbers).toEqual([3, 9999]);
    expect(result.unknownDois).toEqual(['10.1000/fake']);
    expect(result.text).toContain('[1][2]');
    expect(result.text).toContain('展望\n见[2]');
    expect(result.text).not.toMatch(/Invented|fake|9999/);
    expect(() => reviewFromJson({ title: '坏输出', sections: [{ heading: '一', paragraphs: ['见[99]'] }] }, papers)).toThrow('有效引文');
    expect(reviewFromJson({ title: '综述', sections: [{ heading: '一', paragraphs: ['结果 [2]'] }] }, papers).text).toContain('## 一');
  });

  it('requires an exact piece of evidence and a known paper, then inserts only verified record numbers', () => {
    const matches = checkMatches([
      { claim: 1, paper: 1, relation: 'supports', quote: 'uptake increased with the concentration', reason: '测得同方向变化' },
      { claim: 1, paper: 2, relation: 'contrasts', quote: 'uptake decreased at high concentration', reason: '呈现不同趋势' },
      { claim: 2, paper: 1, relation: 'supports', quote: 'unverified excerpt ABC', reason: '模型虚构' },
      { claim: 2, paper: 99, relation: 'supports', quote: 'uptake decreased at high concentration', reason: '不存在的记录' },
    ], 2, papers);
    expect(matches.get(1)).toHaveLength(2);
    expect(matches.has(2)).toBe(false);
    const draft = parseResults({
      findings: ['发现[1]'], tables: ['数据表'], results: ['实际结果[50]'],
      claims: [{ statement: '论断', paragraph: '描述[99]', query: 'test' }],
    });
    const claim = draft.claims[0];
    if (!claim) throw new Error('missing claim');
    expect(claimCitation(claim, papers).placement).toBe(UNSUPPORTED);
    claim.matches = matches.get(1) ?? [];
    expect(claimCitation(claim, papers).placement).toBe('支持 [1]；对照 [2]');
    expect(claimCitation(claim, papers.slice(1)).placement).toBe(`${UNSUPPORTED}；对照 [1]`);
    const body = resultsMarkdown(draft, papers);
    expect(body).toContain('支持 [1]；对照 [2]');
    expect(body).not.toMatch(/\[(50|99)\]|发现\[1\]/);

    const gate = summarizeEvidenceGate(draft.claims, papers);
    expect(gate).toEqual({ total: 1, supported: 1, contrastedOnly: 0, unsupported: 0 });
    const contrastedGate = summarizeEvidenceGate(draft.claims, papers.slice(1));
    expect(contrastedGate).toEqual({ total: 1, supported: 0, contrastedOnly: 1, unsupported: 0 });
    expect(claimCitation(claim, papers.slice(1)).unsupportedTag).toBe('无文献支撑');
  });

  it('flags substantive review paragraphs without any valid citation as unsupported', () => {
    const checked = verifyReview(
      '# 综述\n\n## 研究进展\n\n有证据的段落提到吸附量上升 [1]。\n\n这是一段没有任何有效引文支撑的较长陈述，需要人工核对或补充文献 [99]。',
      papers,
    );
    expect(checked.invalidNumbers).toEqual([99]);
    expect(checked.unsupportedClaims).toHaveLength(1);
    expect(checked.unsupportedClaims?.[0]).toContain('没有任何有效引文支撑');
  });
});
