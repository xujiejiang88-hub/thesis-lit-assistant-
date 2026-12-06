import { describe, expect, it } from 'vitest';
import { extractJson, objectOf } from './llmJson';

describe('LLM JSON parsing', () => {
  it('reads fenced arrays and embedded objects containing escaped quotes and brackets', () => {
    expect(extractJson('说明\n```json\n[{"value":"} [ \\""}]\n```')).toEqual([{ value: '} [ "' }]);
    expect(extractJson('前置文字 {说明} 然后 {"n":[1,2]} 后置')).toEqual({ n: [1, 2] });
  });

  it('ignores private reasoning and rejects unparseable output', () => {
    expect(extractJson('<think>{"discard":true}</think>{"ok":true}')).toEqual({ ok: true });
    expect(() => extractJson('没有 JSON')).toThrow('可解析');
    expect(objectOf(['a'])).toEqual({});
  });
});
