import { afterEach, expect, it, vi } from 'vitest';
import { runPipeline } from './pipeline';
import { newProject, projectReferences, type Project } from './pipelineModel';
import { PROVIDERS } from './providers';

afterEach(() => vi.unstubAllGlobals());

const config = { ...PROVIDERS.grok, provider: 'grok' as const, apiKey: 'fixture-credential' };
const DOI = '10.1234/article';
const providerReply = (data: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });

it('runs both queries, persists each stage, and resumes a failed summary without re-searching', async () => {
  let summaryFailure = true;
  let searches = 0;
  const fetch = vi.fn(async (input: string, options: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === 'api.openalex.org') {
      searches += 1;
      return Response.json({ results: [{
        display_name: 'A retrieved article', publication_year: 2020, doi: DOI, id: 'https://openalex.org/W1',
        abstract_inverted_index: { Measured: [0], value: [1] },
      }] });
    }
    if (url.hostname === 'api.crossref.org') {
      searches += 1;
      return Response.json({ message: { items: [{
        title: ['A retrieved article'], DOI, issued: { 'date-parts': [[2020]] },
      }] } });
    }
    if (url.hostname === 'api.unpaywall.org') {
      expect(url.searchParams.get('email')).toBe('test@example.org');
      return Response.json({ doi: DOI, is_oa: true, best_oa_location: { url_for_pdf: 'https://example.org/oa.pdf' } });
    }
    expect(url.origin).toBe('https://api.x.ai');
    expect(new Headers(options.headers).get('Authorization')).toBe('Bearer fixture-credential');
    const payload = JSON.parse(String(options.body)) as { messages: { content: string }[] };
    const instruction = payload.messages[0]?.content ?? '';
    if (instruction.includes('生成检索词')) return providerReply({
      englishKeywords: ['phase equilibrium'], chineseKeywords: ['相平衡'], suggestedQuery: 'phase equilibrium',
    });
    if (instruction.includes('逐条评分')) return providerReply({ papers: [{ n: 1, score: 95, reason: '相关' }] });
    if (instruction.includes('逐篇用简体中文提炼')) {
      if (summaryFailure) return providerReply({ papers: [] });
      return providerReply({ papers: [{ n: 1, question: '问题', method: '方法', findings: '观察', relevance: '相关' }] });
    }
    if (instruction.includes('学术文献综述')) return providerReply({
      title: '相平衡综述', sections: [{ heading: '进展', paragraphs: ['已发表的方法 [1]，未知引用 [60]。'] }],
    });
    throw new Error(`Unexpected request ${url.origin}`);
  });
  vi.stubGlobal('fetch', fetch);
  let saved = newProject('相平衡', 'step', { includeImports: false, useS2: false, imports: [] });
  const save = async (next: Project) => {
    expect(JSON.stringify(next)).not.toContain(config.apiKey);
    saved = structuredClone(next);
    return saved;
  };
  const signal = new AbortController().signal;
  await runPipeline(saved, config, 'test@example.org', signal, save);
  expect(saved.stage).toBe(1);
  expect(saved.queries).toEqual(['phase equilibrium', '相平衡']);
  expect(searches).toBe(0);
  await runPipeline({ ...saved, mode: 'auto' }, config, 'test@example.org', signal, save);
  expect(searches).toBe(4);
  expect(saved.stage).toBe(3);
  expect(saved.status).toBe('failed');
  expect(saved.papers).toHaveLength(1);
  summaryFailure = false;
  await runPipeline(saved, config, 'test@example.org', signal, save);
  expect(searches).toBe(4);
  expect(saved.status).toBe('done');
  expect(projectReferences(saved)[0]?.pdfUrl).toBe('https://example.org/oa.pdf');
  expect(saved.review?.text).toContain('[1]');
  expect(saved.review?.text).not.toContain('[60]');
  expect(saved.review?.invalidNumbers).toEqual([60]);
});

it('propagates cancellation to active fetches and leaves the stage resumable', async () => {
  const abort = new AbortController();
  let saved = newProject('主题', 'auto', { includeImports: false, useS2: false, imports: [] });
  vi.stubGlobal('fetch', (_input: string, options: RequestInit) => {
    expect(options.signal?.aborted).toBe(false);
    abort.abort();
    expect(options.signal?.aborted).toBe(true);
    return Promise.reject(options.signal?.reason);
  });
  await runPipeline(saved, config, '', abort.signal, async (project) => {
    saved = project;
    return saved;
  });
  expect(saved.status).toBe('cancelled');
  expect(saved.stage).toBe(0);
});
