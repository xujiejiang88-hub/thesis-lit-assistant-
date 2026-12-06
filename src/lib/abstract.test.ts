import { describe, expect, it } from 'vitest';
import { reconstructAbstract } from './abstract';

describe('reconstructAbstract', () => {
  it('returns an empty string when the index is missing', () => {
    expect(reconstructAbstract(null)).toBe('');
    expect(reconstructAbstract(undefined)).toBe('');
    expect(reconstructAbstract({})).toBe('');
  });

  it('places words by their positions, not object order', () => {
    expect(reconstructAbstract({ world: [1], Hello: [0] })).toBe('Hello world');
  });

  it('attaches punctuation tokens and skips holes', () => {
    expect(reconstructAbstract({ This: [0], is: [1], '.': [2] })).toBe('This is.');
    expect(reconstructAbstract({ a: [0], b: [2] })).toBe('a b');
    expect(reconstructAbstract({ '(': [0], Hello: [1], ')': [2] })).toBe('(Hello)');
  });

  it('ignores invalid positions and non-array entries', () => {
    const index = { bad: 'nope' as unknown as number[], ok: [0], x: [-1, 0.5, 50000] };
    expect(reconstructAbstract(index)).toBe('ok');
  });
});
