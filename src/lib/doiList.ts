import { lookupCrossref } from './crossref';
import { normalizeDoi } from './ids';
import { delay } from './network';
import type { Paper } from '../types';

export function parseDoiList(text: string): { dois: string[]; rejected: string[] } {
  const dois = new Set<string>();
  const rejected: string[] = [];
  const normalized = text.replace(/doi:\s+(?=10\.\d{4,9}\/)/gi, 'doi:');
  for (const part of normalized.split(/[\r\n\t，；,;]+|\s+(?=(?:https?:\/\/|doi:\s*|10\.\d{4,9}\/))/i)) {
    const raw = part.trim().replace(/^\s*(?:\[\d+\]|\d+[.)](?=\s|$))\s*/, '');
    if (!raw) continue;
    const doi = normalizeDoi(raw);
    if (doi) dois.add(doi);
    else rejected.push(raw);
  }
  return { dois: [...dois], rejected };
}

export async function resolveDois(dois: string[], email: string, signal: AbortSignal, progress: (done: number) => void) {
  const papers: Paper[] = [];
  const failures: string[] = [];
  // Crossref's anonymous pool allows fewer requests per second than the polite pool.
  for (const [index, doi] of dois.entries()) {
    signal.throwIfAborted();
    try {
      papers.push(await lookupCrossref(doi, email, signal));
    } catch (error) {
      signal.throwIfAborted();
      failures.push(`${doi} · ${error instanceof Error ? error.message : '解析失败'}`);
    }
    progress(index + 1);
    if (index < dois.length - 1) await delay(1000, signal);
  }
  return { papers, failures };
}
