import { afterEach, expect, it, vi } from 'vitest';
import { matchResults } from './matcher';
import { newProject, projectReferences } from './pipelineModel';
import { PROVIDERS } from './providers';
import { parseTaggedReferences } from './referenceImport';
import { resultsMarkdown } from './resultsModel';

afterEach(() => vi.unstubAllGlobals());

it('matches a project abstract, performs targeted retrieval for a gap, and appends its real reference', async () => {
  const papers = parseTaggedReferences(`TY  - JOUR
TI  - Original project record
DO  - 10.1000/original
AB  - Existing measurements show that the response rises with temperature.
ER  -`).papers;
  const initial = newProject('热效应', 'auto', { includeImports: true, useS2: false, imports: [] });
  const project = {
    ...initial, papers, screening: papers.map((paper) => ({ paperId: paper.id, score: 95, reason: '相关', selected: true })),
    materials: [{ id: 'notes', name: '研究笔记', text: 'A/B 系列响应趋势不同。' }],
  };
  const sourceCalls: string[] = [];
  const response = (data: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === 'api.crossref.org') {
      sourceCalls.push(url.searchParams.get('query.bibliographic') ?? '');
      return Response.json({ message: { items: [{
        DOI: '10.1000/new', title: ['Targeted record'], issued: { 'date-parts': [[2023]] },
        abstract: 'Secondary data confirm that pressure changes the absorption rate.',
      }] } });
    }
    if (url.hostname === 'api.openalex.org') return Response.json({ results: [] });
    expect(url.hostname).toBe('api.x.ai');
    const request = JSON.parse(String(init.body)) as { messages: { content: string }[] };
    if (request.messages[0]?.content.includes('学生上传')) return response({
      findings: ['响应随实验条件变化'], results: ['如实报告两系列数据。'], tables: [],
      claims: [
        { statement: '响应受温度影响', paragraph: '实验观察可与温度效应比较。', query: 'temperature response' },
        { statement: '速率受压力影响', paragraph: '压力变化也可能影响速率 [99]。', query: 'effect of pressure on absorption rate' },
      ],
    });
    if (request.messages[1]?.content.includes('Original project record')) return response({ matches: [
      { claim: 1, paper: 1, relation: 'supports', quote: 'response rises with temperature', reason: '摘要记录相同方向' },
    ] });
    return response({ matches: [
      { claim: 1, paper: 1, relation: 'supports', quote: 'pressure changes the absorption rate', reason: '结果显示压力效应' },
    ] });
  });
  const config = { ...PROVIDERS.grok, provider: 'grok' as const, apiKey: 'test-key' };
  const output = await matchResults(project, config, '', new AbortController().signal, () => {});
  const references = projectReferences({ ...project, ...output });
  expect(sourceCalls).toEqual(['temperature response', 'effect of pressure on absorption rate']);
  expect(references.map((paper) => paper.doi)).toEqual(['10.1000/original', '10.1000/new']);
  const markdown = resultsMarkdown(output.results, references);
  expect(markdown).toContain('支持 [1]');
  expect(markdown).toContain('支持 [2]');
  expect(markdown).not.toContain('[99]');
});
