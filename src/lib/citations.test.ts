import { describe, expect, it } from 'vitest';
import { buildOutline, sanitizeCitations } from './citations';
import { extractJson } from './text';
import { parseReadingList } from './readingList';

describe('citation checks', () => {
  it('strips citation numbers that do not map to a returned paper', () => {
    const result = sanitizeCitations('见【1】与 [4]，DOI 10.9999/not-real。', 2, ['10.1000/abc']);
    expect(result.text).toContain('[1]');
    expect(result.text).not.toContain('[4]');
    expect(result.invalidNumbers).toEqual([4]);
    expect(result.unknownDois).toEqual(['10.9999/not-real']);
  });

  it('does not flag a DOI that belongs to a selected paper', () => {
    const result = sanitizeCitations('见 10.1000/ABC.', 1, ['https://doi.org/10.1000/abc']);
    expect(result.unknownDois).toEqual([]);
  });

  it('drops a bibliography the model invented and keeps only real numbers', () => {
    const outline = buildOutline(
      {
        title: '提纲',
        sections: [{ heading: '背景', bullets: ['胺吸收适用于低分压烟气 [1]，忽略 [9]。'] }],
        references: ['[9] Fake Author. Invented paper[J]. Nature, 2020.'],
      },
      1,
      ['10.1000/abc'],
    );
    expect(JSON.stringify(outline)).not.toContain('Fake Author');
    expect(outline.sections[0]?.bullets[0]).toContain('[1]');
    expect(outline.sections[0]?.bullets[0]).not.toContain('[9]');
    expect(outline.invalidNumbers).toEqual([9]);
    expect(outline.usedFallbackText).toBe(false);
    expect(outline.unsupportedBulletCount).toBe(0);

    const uncited = buildOutline(
      {
        title: '提纲',
        sections: [{ heading: '背景', bullets: ['没有引用的断言 [99]。', '有效引用的断言 [1]。'] }],
      },
      1,
      ['10.1000/abc'],
    );
    expect(uncited.unsupportedBulletCount).toBe(1);
  });
});

describe('JSON and reading-list import', () => {
  it('parses fenced JSON', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('说明 {"a":2} 结束')).toEqual({ a: 2 });
  });

  it('imports reading items and ignores an API key field', () => {
    const parsed = parseReadingList({
      apiKey: 'xai-secretvalue',
      items: [
        {
          id: '1',
          paper: {
            id: '1',
            title: 'T',
            authors: [{ displayName: 'A' }],
            oaUrl: 'javascript:alert(1)',
            publisher: '化学工业出版社',
            publicationPlace: '北京',
          },
          notes: 'n',
          tags: ['电池'],
          addedAt: '2026-01-01',
        },
        { id: '', paper: { title: 'bad' } },
      ],
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.rejected).toBe(1);
    expect(parsed.items[0]?.paper.oaUrl).toBeNull();
    expect(parsed.items[0]?.paper.publisher).toBe('化学工业出版社');
    expect(parsed.items[0]?.paper.publicationPlace).toBe('北京');
    expect(JSON.stringify(parsed)).not.toContain('secret');
    expect(JSON.stringify(parsed)).not.toContain('javascript:');
  });
});
