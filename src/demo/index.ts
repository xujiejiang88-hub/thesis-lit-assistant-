import rawDemo from './co2Demo.json';
import type { LiteratureOutline } from '../lib/citations';
import type { KeywordSuggestion, Paper, PaperSummary } from '../types';

export type DemoLocale = 'zh' | 'en';

export interface DemoBundle {
  metadataSource: string;
  topic: string;
  query: string;
  yearFrom: number;
  yearTo: number;
  keywords: KeywordSuggestion;
  papers: Paper[];
  summaries: Record<string, PaperSummary>;
  outline: LiteratureOutline;
}

const demoPapers = rawDemo.papers as Paper[];

export function getDemoBundle(locale: DemoLocale): DemoBundle {
  return {
    metadataSource: rawDemo.metadataSource,
    topic: rawDemo.topic[locale],
    query: rawDemo.query,
    yearFrom: rawDemo.yearFrom,
    yearTo: rawDemo.yearTo,
    keywords: rawDemo.keywords as KeywordSuggestion,
    papers: demoPapers,
    summaries: rawDemo.summaries[locale] as Record<string, PaperSummary>,
    outline: rawDemo.outline[locale] as LiteratureOutline,
  };
}

export function getDemoSummary(paperId: string, locale: DemoLocale): PaperSummary | null {
  const map = rawDemo.summaries[locale] as Record<string, PaperSummary | undefined>;
  return map[paperId] ?? null;
}
