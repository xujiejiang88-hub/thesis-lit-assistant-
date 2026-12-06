import { lookupCrossref } from './crossref';
import { normalizeDoi } from './ids';
import { delay } from './network';
import type { Paper } from '../types';

export function parseDoiList(text: string): { dois: string[]; rejected: string[] } {
  const dois = new Set<string>();
  const rejected: string[] = [];
  const normalized = text
    .replace(/doi\s*[:：]\s*(?=https?:\/\/|10\.\d{4,9}\/)/gi, 'doi:')
    .replace(/^\uFEFF/, '');
  for (const part of normalized.split(/[\r\n\t，；]+|[,;]+(?=\s|$|https?:\/\/|doi:|10\.\d{4,9}\/)|\s+(?=(?:https?:\/\/|doi:|10\.\d{4,9}\/))/i)) {
    const raw = part.trim().replace(/^(?:\[\d+\]|\d+[.)](?=\s|$)|[-*]\s+)\s*/, '');
    if (!raw) continue;
    const value = raw.replace(/^doi:/i, '');
    const wrapped = /^(?:<(.+)>|\((.+)\)|\[(.+)\])$/.exec(value);
    const doi = normalizeDoi(wrapped ? wrapped[1] ?? wrapped[2] ?? wrapped[3] : value);
    if (doi) dois.add(doi);
    else rejected.push(raw);
  }
  return { dois: [...dois], rejected };
}

export async function resolveDois(dois: string[], email: string, signal: AbortSignal, progress: (done: number) => void) {
  signal.throwIfAborted();
  const papers: Paper[] = [];
  const failures: string[] = [];
  const seen = new Set<string>();
  // Crossref's anonymous pool allows fewer requests per second than the polite pool.
  for (const [index, raw] of dois.entries()) {
    signal.throwIfAborted();
    const doi = normalizeDoi(raw);
    if (!doi) {
      failures.push(`${raw} · DOI 格式无效`);
    } else if (!seen.has(doi)) {
      if (seen.size) await delay(1000, signal);
      seen.add(doi);
      try {
        papers.push(await lookupCrossref(doi, email, signal));
      } catch (error) {
        signal.throwIfAborted();
        failures.push(`${doi} · ${error instanceof Error ? error.message : '解析失败'}`);
      }
    }
    progress(index + 1);
  }
  return { papers, failures };
}
