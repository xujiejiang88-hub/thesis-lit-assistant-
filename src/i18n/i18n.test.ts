import { describe, expect, it } from 'vitest';
import { en } from './en';
import { zh } from './zh';
import { formatMessage } from './index';

describe('i18n dictionaries', () => {
  it('keeps identical key sets in zh and en dictionaries', () => {
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(zhKeys);
    for (const key of zhKeys) {
      expect(zh[key as keyof typeof zh].trim().length).toBeGreaterThan(0);
      expect(en[key as keyof typeof en].trim().length).toBeGreaterThan(0);
    }
  });

  it('interpolates placeholders cleanly', () => {
    expect(formatMessage(zh.outlineSelectedHeading, { count: 4 })).toBe('已选 4 篇');
    expect(formatMessage(en.outlineSelectedHeading, { count: 4 })).toBe('4 selected');
    expect(formatMessage('Hello {name}', { name: 'World' })).toBe('Hello World');
  });
});
