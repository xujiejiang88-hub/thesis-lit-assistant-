/**
 * Rebuilds an OpenAlex abstract_inverted_index.
 * Word positions are 0-based. A missing slot is dropped when whitespace is collapsed.
 * Spaces before punctuation tokens are removed so "is" + "." reads "is."
 */
export function reconstructAbstract(index: Record<string, number[]> | null | undefined): string {
  if (!index || typeof index !== 'object' || Array.isArray(index)) return '';
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos !== 'number' || !Number.isInteger(pos) || pos < 0 || pos > 20000) continue;
      words[pos] = word;
    }
  }
  return words
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')');
}
