import { describe, expect, it } from 'vitest';
import { getDemoBundle, getDemoSummary } from './index';
import { sanitizeCitations } from '../lib/citations';

describe('bundled CO2 demo dataset', () => {
  it('provides verified OpenAlex papers with valid DOIs and metadata', () => {
    const zh = getDemoBundle('zh');
    const en = getDemoBundle('en');

    expect(zh.papers.length).toBeGreaterThanOrEqual(5);
    expect(zh.papers.length).toBe(en.papers.length);

    for (const paper of zh.papers) {
      expect(paper.title.length).toBeGreaterThan(5);
      expect(paper.doi).toMatch(/^10\.\d{4,9}\/\S+/);
      expect(paper.authors.length).toBeGreaterThan(0);
      expect(paper.year).toBeGreaterThanOrEqual(2018);
      expect(paper.sources).toContain('openalex');
    }
  });

  it('includes clearly labeled sample summaries and valid outline citations for both locales', () => {
    for (const locale of ['zh', 'en'] as const) {
      const bundle = getDemoBundle(locale);
      const marker = locale === 'zh' ? '示例数据' : 'Sample Data';
      expect(bundle.outline.title).toContain(marker);

      const knownDois = bundle.papers.map((paper) => paper.doi ?? '').filter(Boolean);
      for (const section of bundle.outline.sections) {
        for (const bullet of section.bullets) {
          const checked = sanitizeCitations(bullet, bundle.papers.length, knownDois);
          expect(checked.invalidNumbers).toEqual([]);
          expect(checked.unknownDois).toEqual([]);
        }
      }

      for (const paper of bundle.papers) {
        const summary = getDemoSummary(paper.id, locale);
        expect(summary).not.toBeNull();
        expect(summary?.question).toContain(marker);
        expect(summary?.caveat).toContain(marker);
      }
    }
  });
});
