import { normalizeDoi, normalizeTitle } from './ids';

export interface DedupeFields {
  doi: string | null;
  title: string;
}

export function dedupePapers<T extends DedupeFields>(
  papers: readonly T[],
  merge: (left: T, right: T) => T,
  { matchByTitle = true } = {},
): T[] {
  const result: T[] = [];
  const doiIndex = new Map<string, number>();
  const titleIndex = new Map<string, number[]>();

  for (const paper of papers) {
    const doi = normalizeDoi(paper.doi);
    const title = matchByTitle ? normalizeTitle(paper.title) : '';
    const doiHit = doi ? doiIndex.get(doi) : undefined;
    const titleHit = titleIndex.get(title)?.find((index) => {
      const candidate = result[index];
      const candidateDoi = candidate && normalizeDoi(candidate.doi);
      return !doi || !candidateDoi || doi === candidateDoi;
    });
    const hit = doiHit ?? titleHit;

    if (hit == null) {
      const index = result.length;
      result.push(paper);
      if (doi) doiIndex.set(doi, index);
      if (title) titleIndex.set(title, [...(titleIndex.get(title) ?? []), index]);
      continue;
    }

    const current = result[hit];
    if (!current) continue;
    const merged = merge(current, paper);
    result[hit] = merged;
    const mergedDoi = normalizeDoi(merged.doi);
    const mergedTitle = matchByTitle ? normalizeTitle(merged.title) : '';
    if (doi) doiIndex.set(doi, hit);
    if (mergedDoi) doiIndex.set(mergedDoi, hit);
    for (const alias of new Set([title, mergedTitle])) {
      const candidates = titleIndex.get(alias) ?? [];
      if (alias && !candidates.includes(hit)) titleIndex.set(alias, [...candidates, hit]);
    }
  }

  return result;
}
