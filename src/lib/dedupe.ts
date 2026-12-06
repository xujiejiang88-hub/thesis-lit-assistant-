import { normalizeDoi, normalizeTitle } from './ids';

export interface DedupeFields {
  doi: string | null;
  title: string;
}

export function dedupePapers<T extends DedupeFields>(
  papers: readonly T[],
  merge: (left: T, right: T) => T,
): T[] {
  const result: T[] = [];
  const doiIndex = new Map<string, number>();
  const titleIndex = new Map<string, number>();

  for (const paper of papers) {
    const doi = normalizeDoi(paper.doi);
    const title = normalizeTitle(paper.title);
    const doiHit = doi ? doiIndex.get(doi) : undefined;
    const titleHit = title ? titleIndex.get(title) : undefined;
    const hit = doiHit ?? titleHit;

    if (hit == null) {
      const index = result.length;
      result.push(paper);
      if (doi) doiIndex.set(doi, index);
      if (title) titleIndex.set(title, index);
      continue;
    }

    const current = result[hit];
    if (!current) continue;
    const merged = merge(current, paper);
    result[hit] = merged;
    const mergedDoi = normalizeDoi(merged.doi);
    const mergedTitle = normalizeTitle(merged.title);
    if (doi) doiIndex.set(doi, hit);
    if (mergedDoi) doiIndex.set(mergedDoi, hit);
    if (title) titleIndex.set(title, hit);
    if (mergedTitle) titleIndex.set(mergedTitle, hit);
  }

  return result;
}
