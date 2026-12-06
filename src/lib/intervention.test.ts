import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Paper } from '../types';
import { complete } from './llm';
import { runPipeline } from './pipeline';
import { deepenPaper, deepenSection, regenerateReviewSection } from './pipelineAi';
import {
  addPaperToProject,
  invalidateStages,
  newProject,
  reorderScreening,
  type Project,
} from './pipelineModel';
import { cloneDefaultPrompts } from './prompts';
import { PROVIDERS } from './providers';
import { parseReviewSections, replaceReviewSection } from './review';

afterEach(() => vi.unstubAllGlobals());

const cloudConfig = { ...PROVIDERS.deepseek, provider: 'deepseek' as const, apiKey: 'cloud-test-key' };
const providerReply = (data: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });

const paperA: Paper = {
  id: 'doi:10.1000/a',
  doi: '10.1000/a',
  title: 'Copper catalyst selectivity in CO2RR',
  authors: [{ displayName: 'Lin Wei', given: 'Wei', family: 'Lin' }],
  year: 2023,
  venue: 'ACS Catalysis',
  citations: 88,
  abstract: 'Oxide-derived copper achieved 62% ethylene Faradaic efficiency at -0.9 V vs RHE in alkaline media.',
  isOpenAccess: true,
  oaUrl: 'https://oa.example.org/a',
  pdfUrl: 'https://oa.example.org/a.pdf',
  recordUrl: 'https://pubs.example.org/a',
  volume: null,
  issue: null,
  pages: null,
  language: 'en',
  type: 'journal-article',
  sources: ['openalex'],
};

const paperNoAbstract: Paper = {
  ...paperA,
  id: 'doi:10.1000/noabs',
  doi: '10.1000/noabs',
  title: 'Title-only record without abstract',
  abstract: '',
  isOpenAccess: false,
  oaUrl: null,
  pdfUrl: null,
};

describe('human-in-the-loop intervention, dirty-edit protection, deep notes, and bridge fallback', () => {
  it('protects dirty user edits across resume, pause-after-stage, and mid-run steering', async () => {
    const promptsUsed: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string, options: RequestInit) => {
      const url = new URL(input);
      if (url.hostname === 'api.openalex.org') {
        return Response.json({
          results: [{
            display_name: paperA.title,
            publication_year: 2023,
            doi: paperA.doi,
            id: 'https://openalex.org/W1',
            abstract_inverted_index: { Oxide: [0], derived: [1], copper: [2] },
          }],
        });
      }
      if (url.hostname === 'api.crossref.org') {
        return Response.json({ message: { items: [] } });
      }
      const payload = JSON.parse(String(options.body)) as { messages: { content: string }[] };
      const sys = payload.messages[0]?.content ?? '';
      promptsUsed.push(sys);
      if (sys.includes('逐条评分')) return providerReply({ papers: [{ n: 1, score: 82, reason: 'AI 评分理由' }] });
      if (sys.includes('逐篇用简体中文提炼')) {
        return providerReply({
          papers: [{ n: 1, question: 'AI 问题', method: 'AI 方法', findings: 'AI 发现', limitations: 'AI 局限', relevance: 'AI 关联' }],
        });
      }
      throw new Error(`Unexpected prompt: ${sys.slice(0, 60)}`);
    }));

    let saved = newProject('CO2 还原', 'auto', { includeImports: false, useS2: false, imports: [] });
    // User edits queries BEFORE search (stage 0 override)
    saved.queries = ['custom copper co2 query'];
    saved.overrides = { queries: true };
    const save = async (next: Project) => {
      saved = structuredClone(next);
      return saved;
    };

    // Pause right after stage 0 finishes -> stage 0 should KEEP user's custom query without calling LLM!
    let pauseNow = true;
    await runPipeline(saved, cloudConfig, '', new AbortController().signal, save, {
      prompts: cloneDefaultPrompts(),
      getSteering: () => '重点关注法拉第效率',
      shouldPauseAfterStage: () => pauseNow,
    });
    expect(saved.stage).toBe(1);
    expect(saved.status).toBe('ready');
    expect(saved.queries).toEqual(['custom copper co2 query']);
    expect(promptsUsed).toHaveLength(0);

    // Run stage 1 & 2, pausing after stage 2 with steering applied
    pauseNow = false;
    let stagesCompleted = 0;
    await runPipeline(saved, cloudConfig, '', new AbortController().signal, save, {
      prompts: cloneDefaultPrompts(),
      getSteering: () => '重点关注法拉第效率',
      shouldPauseAfterStage: () => {
        stagesCompleted += 1;
        return stagesCompleted >= 2;
      },
    });
    expect(saved.stage).toBe(3);
    expect(promptsUsed.some((p) => p.includes('重点关注法拉第效率'))).toBe(true);

    // User manually edits summary for paperA and marks override, AND edits review body
    const pid = saved.papers[0]!.id;
    saved.summaries[pid] = {
      question: '用户手写研究问题',
      method: '用户手写方法',
      findings: '用户手写发现',
      limitations: '用户手写局限',
      relevance: '用户手写关联',
      noAbstract: false,
      caveat: null,
    };
    saved.review = { text: '# 我的手写综述\n\n## 引言\n\n用户修改的段落 [1]。', invalidNumbers: [], unknownDois: [] };
    saved.overrides = {
      ...saved.overrides,
      summaries: { [pid]: true },
      review: true,
    };

    // Resuming stage 3 & 4 must NOT silently overwrite user's edited summary or review!
    const callsBefore = promptsUsed.length;
    await runPipeline(saved, cloudConfig, '', new AbortController().signal, save, {
      prompts: cloneDefaultPrompts(),
      shouldPauseAfterStage: () => false,
    });
    expect(saved.summaries[pid]?.question).toBe('用户手写研究问题');
    expect(saved.review?.text).toContain('用户修改的段落 [1]');
    expect(promptsUsed.length).toBe(callsBefore);
  });

  it('reorders screening, adds papers from library, and preserves overrides during non-destructive invalidation', () => {
    let project = newProject('测试课题', 'step', { includeImports: true, useS2: false, imports: [] });
    project = addPaperToProject(project, paperA);
    project.screening = [
      { paperId: paperA.id, score: 85, reason: '核心', selected: true, userOverride: true },
      { paperId: paperNoAbstract.id, score: 70, reason: '参考', selected: true },
    ];
    project.papers = [paperA, paperNoAbstract];
    project.summaries[paperA.id] = {
      question: '保留我的总结',
      method: '方法',
      findings: '发现',
      relevance: '相关',
      noAbstract: false,
      caveat: null,
    };
    project.overrides = { summaries: { [paperA.id]: true } };

    const reordered = reorderScreening(project.screening, paperNoAbstract.id, 'up');
    expect(reordered[0]?.paperId).toBe(paperNoAbstract.id);
    expect(reordered[0]?.userOverride).toBe(true);

    const preserved = invalidateStages(project, 3, { preserveOverrides: true });
    expect(preserved.summaries[paperA.id]?.question).toBe('保留我的总结');

    const wiped = invalidateStages(project, 3, { preserveOverrides: false });
    expect(wiped.summaries).toEqual({});
  });

  it('enforces evidence gate in deepenPaper, deepenSection, and single-section restyle', async () => {
    // 1) Title-only paper returns honest caveat without making any AI network call.
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const titleOnlyNote = await deepenPaper({
      config: cloudConfig,
      topic: 'CO2 还原',
      paper: paperNoAbstract,
      signal: new AbortController().signal,
    });
    expect(titleOnlyNote.evidenceSource).toBe('title-only');
    expect(titleOnlyNote.caveat).toContain('证据门控');
    expect(fetchSpy).not.toHaveBeenCalled();

    // 2) deepenSection strips out-of-range citations [99] and unknown DOIs.
    vi.stubGlobal('fetch', vi.fn(async () =>
      providerReply({
        question: '铜催化剂选择性问题 [1]',
        method: '对比氧化物衍生铜 [1][99]',
        findings: '乙烯法拉第效率达 62% [1]，虚假文献 10.9999/fake [88]',
        limitations: '缺乏长期稳定性数据 [1]',
        relevance: '为本课题电极改性提供依据 [1]',
      }),
    ));
    const secNote = await deepenSection({
      config: cloudConfig,
      topic: 'CO2 还原',
      heading: '催化机理',
      sectionBody: '氧化物衍生铜提高选择性 [1]。',
      papers: [paperA],
      summaries: {},
      signal: new AbortController().signal,
    });
    expect(secNote.findings).toContain('[1]');
    expect(secNote.findings).not.toContain('[88]');
    expect(secNote.method).not.toContain('[99]');
    expect(secNote.citedNumbers).toEqual([1]);

    // 3) Single-section restyle replaces ONLY the targeted section while preserving others.
    vi.stubGlobal('fetch', vi.fn(async () =>
      providerReply({
        heading: '催化机理（精炼版）',
        paragraphs: ['改写后的机理分析指出氧化物衍生铜在碱性介质中具有高乙烯选择性 [1][42]。'],
      }),
    ));
    const originalMd = '# 铜基 CO2 还原综述\n\n## 研究背景\n\n背景段落保持不变 [1]。\n\n## 催化机理\n\n旧机理段落 [1]。';
    const parsed = parseReviewSections(originalMd);
    expect(parsed.sections).toHaveLength(2);
    const restyled = await regenerateReviewSection({
      config: cloudConfig,
      topic: 'CO2 还原',
      heading: '催化机理',
      currentBody: '旧机理段落 [1]。',
      otherHeadings: ['研究背景'],
      papers: [paperA],
      summaries: {},
      sectionInstruction: '更学术精炼',
      signal: new AbortController().signal,
    });
    expect(restyled.body).toContain('[1]');
    expect(restyled.body).not.toContain('[42]');
    const updatedMd = replaceReviewSection(originalMd, 1, restyled.heading, restyled.body);
    expect(updatedMd).toContain('背景段落保持不变 [1]。');
    expect(updatedMd).toContain('## 催化机理（精炼版）');
    expect(updatedMd).not.toContain('旧机理段落');
  });

  it('prefers local bridge and falls back cleanly to cloud when bridge is unreachable', async () => {
    const fallbackEvents: Array<{ from: string; to: string; reason: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input);
      if (url.hostname === '127.0.0.1') {
        return new Response('bridge down', { status: 502 });
      }
      if (url.hostname === 'api.deepseek.com') {
        return Response.json({ choices: [{ message: { content: '{"ok":true}' } }] });
      }
      throw new Error(`Unexpected host ${url.hostname}`);
    }));

    const output = await complete(
      {
        ...PROVIDERS.bridge,
        provider: 'bridge',
        apiKey: 'bridge-token',
        fallbackConfig: cloudConfig,
        onFallback: (info) => fallbackEvents.push(info),
      },
      [{ role: 'user', content: 'hello' }],
      200,
    );

    expect(output).toBe('{"ok":true}');
    expect(fallbackEvents).toHaveLength(1);
    expect(fallbackEvents[0]?.from).toBe('bridge');
    expect(fallbackEvents[0]?.to).toBe('deepseek');
  });
});
