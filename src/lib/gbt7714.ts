import {
  createCite,
  GBT7714_STYLE_ID,
  referenceIsChinese,
  toCslItem,
  type CslAuthor,
  type ReferenceInput,
} from './csl';

export type { CslAuthor, ReferenceInput };

function stripNumberPrefix(entry: string): string {
  return entry.replace(/^\[\d+\]\s*/, '').replace(/\s+/g, ' ').trim();
}

/**
 * Formats a single reference according to the vendored GB/T 7714-2015 numeric CSL
 * (vendor/csl/china-national-standard-gb-t-7714-2015-numeric.csl) via citation-js.
 *
 * Chinese references render with zh-CN locale ("等" after 3 authors);
 * non-Chinese references render with en-US locale ("et al." after 3 authors).
 */
export function formatGbt7714(input: ReferenceInput): string {
  const chinese = referenceIsChinese(input);
  const lang = chinese ? 'zh-CN' : 'en-US';
  const item = toCslItem(input, { id: 'ref-1', allowAnonymous: true });
  const cite = createCite([item]);
  const formatted = cite.format('bibliography', {
    format: 'text',
    template: GBT7714_STYLE_ID,
    lang,
  }) as string;
  return stripNumberPrefix(formatted);
}

/**
 * Formats a numbered GB/T 7714-2015 reference list using citation-js + vendored CSL.
 * Each item respects its own language locale so mixed Chinese/English thesis bibliographies
 * use "等" for Chinese works and "et al." for English works.
 */
export function formatGbtList(items: readonly ReferenceInput[]): string {
  return items.map((item, index) => `[${index + 1}] ${formatGbt7714(item)}`).join('\n');
}
