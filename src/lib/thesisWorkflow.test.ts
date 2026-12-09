import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Paper } from '../types';
import { capAutoScreening, newProject, SELECT_LIMIT, type Project, type Screening } from './pipelineModel';
import { exportSlidesPptx } from './pptxExport';
import { getCurrentQualityReview, jaccardSimilarity, runDeterministicQualityReview } from './qualityReview';
import { runThesisWorkflow } from './thesisWorkflow';
import type { LlmConfig } from './providers';
import { resolveWorkflowAi, type WorkflowAiRouting } from './workflowAi';
import { appendUnreferencedVisualSlides, buildDefaultSlides, extractFiguresFromMaterials, extractTablesFromMaterials, renderChartSvg } from './visuals';
import {
  buildAiCollabPackageZip,
  buildAiHandoffJson,
  buildFormalPackageZip,
  buildFormalThesisMarkdown,
} from './workflowExports';
import {
  applySearchRecommendation,
  buildHeuristicSearchRecommendation,
  ensureWorkflow,
  markWorkflowStageSkipped,
  plannedSearchQueries,
  reorderSearchSources,
  resetWorkflowStage,
  resolveWorkflowPrimaryAction,
  WORKFLOW_STAGES,
} from './workflowModel';
// @ts-expect-error Portable zero-dep ESM CLI validator script
import { auditDraftAndHandoff } from '../../skills/thesis-workflow/scripts/check-handoff.mjs';

const samplePaper: Paper = {
  id: 'doi:10.1000/cu-co2',
  doi: '10.1000/cu-co2',
  title: 'Oxide-derived copper catalysts for electrocatalytic CO2 reduction to ethylene',
  authors: [{ displayName: 'Zhang Wei', given: 'Wei', family: 'Zhang' }],
  year: 2024,
  venue: 'ACS Catalysis',
  citations: 145,
  abstract:
    'Oxide-derived copper electrodes achieved 64% Faradaic efficiency toward ethylene at -0.9 V vs RHE in alkaline electrolyte.',
  isOpenAccess: true,
  oaUrl: 'https://oa.example.org/cu-co2',
  pdfUrl: 'https://oa.example.org/cu-co2.pdf',
  recordUrl: 'https://pubs.example.org/cu-co2',
  volume: '14',
  issue: '2',
  pages: '1120-1131',
  language: 'en',
  type: 'journal-article',
  sources: ['openalex', 'crossref'],
};

function makeSeededProject(): Project {
  const project = newProject('CO2 电催化还原 铜基催化剂', 'step', {
    includeImports: true,
    useS2: false,
    imports: [samplePaper],
  });
  project.materials = [
    {
      id: 'mat-csv',
      name: 'catalyst-data.csv',
      text: '工作表：Sheet1（读取 4 行）\n催化剂\t乙烯法拉第效率(%)\t电流密度(mA/cm2)\nCu-foil\t28.5\t42\nOD-Cu\t64.2\t118\nCu-Ag\t59.1\t105',
    },
    {
      id: 'mat-note',
      name: 'lab-notes.md',
      text: '实验发现氧化物衍生铜在碱性体系中具有更高乙烯选择性，但长期稳定性测试尚未完成。',
    },
  ];
  project.papers = [samplePaper];
  project.screening = [
    { paperId: samplePaper.id, score: 94, reason: '核心机理文献', selected: true },
  ];
  project.results = {
    findings: ['OD-Cu 乙烯法拉第效率达到 64.2%'],
    tables: ['catalyst-data.csv 涵盖 3 种铜基催化剂'],
    results: ['在相同电位下，OD-Cu 明显优于常规 Cu-foil。'],
    claims: [
      {
        statement: '氧化物衍生铜可显著提升乙烯法拉第效率。',
        paragraph: '实测 OD-Cu 乙烯法拉第效率高于常规铜箔。',
        query: 'oxide-derived copper ethylene faradaic efficiency',
        matches: [
          {
            paperId: samplePaper.id,
            relation: 'supports',
            quote: 'Oxide-derived copper electrodes achieved 64% Faradaic efficiency toward ethylene',
            reason: '直接支持 OD-Cu 高乙烯选择性。',
          },
        ],
      },
      {
        statement: '某种未验证助剂可将寿命延长至 1000 小时。',
        paragraph: '该推测尚未检索到文献支持。',
        query: 'copper catalyst 1000 hour stability',
        matches: [],
      },
    ],
    warnings: [],
  };
  return project;
}

describe('screening inclusion cap', () => {
  it('does not let a second search keep every previously selected paper and add more', () => {
    const previous: Screening[] = Array.from({ length: SELECT_LIMIT }, (_, index) => ({
      paperId: `old-${index}`,
      score: 80 - index,
      reason: '上一轮已纳入',
      selected: true,
    }));
    const incoming: Screening[] = Array.from({ length: 5 }, (_, index) => ({
      paperId: `new-${index}`,
      score: 95 - index,
      reason: '新检索到的高相关文献',
      selected: false,
    }));
    const pinned: Screening = {
      paperId: 'pinned',
      score: 40,
      reason: '用户手动保留',
      selected: true,
      userOverride: true,
    };
    const capped = capAutoScreening([pinned], [...previous, ...incoming]);
    const selected = capped.filter((row) => row.selected);
    expect(selected).toHaveLength(SELECT_LIMIT);
    expect(selected.map((row) => row.paperId)).toContain('pinned');
    expect(selected.map((row) => row.paperId)).toEqual(
      expect.arrayContaining(['new-0', 'new-1', 'new-2', 'new-3', 'new-4']),
    );
    expect(selected.filter((row) => row.paperId.startsWith('old-'))).toHaveLength(SELECT_LIMIT - 1 - 5);
  });
});

describe('workflow stage handoff', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps an unfinished stage runnable and moves a finished stage forward', () => {
    const project = newProject('锂离子电池正极材料改性', 'step', {
      includeImports: false,
      useS2: false,
      imports: [],
    });
    const wf = ensureWorkflow(project);
    expect(resolveWorkflowPrimaryAction(wf, 'ingest')).toEqual({ stageId: 'ingest', kind: 'run' });

    wf.stageStatuses.ingest = 'done';
    wf.stageStatuses.search = 'ready';
    wf.currentStage = 1;
    expect(resolveWorkflowPrimaryAction(wf, 'ingest')).toEqual({ stageId: 'search', kind: 'continue' });
    expect(resolveWorkflowPrimaryAction(wf, 'search')).toEqual({ stageId: 'search', kind: 'run' });

    wf.stageStatuses.search = 'failed';
    expect(resolveWorkflowPrimaryAction(wf, 'ingest')).toEqual({ stageId: 'search', kind: 'continue' });

    wf.stageStatuses.search = 'done';
    wf.stageStatuses.typeset = 'ready';
    expect(resolveWorkflowPrimaryAction(wf, 'search')).toEqual({ stageId: 'typeset', kind: 'continue' });

    for (const id of WORKFLOW_STAGES) wf.stageStatuses[id] = 'done';
    expect(resolveWorkflowPrimaryAction(wf, 'export')).toEqual({ stageId: 'export', kind: 'run' });
  });

  it('uses a saved query, otherwise the recommendation, otherwise the topic', () => {
    const project = newProject('锂离子电池正极材料改性', 'step', {
      includeImports: false,
      useS2: false,
      imports: [],
    });
    expect(plannedSearchQueries(project)).toEqual(['锂离子电池正极材料改性']);

    const wf = ensureWorkflow(project);
    wf.searchPlan.recommendation = {
      ...wf.searchPlan.recommendation!,
      suggestedQueries: ['lithium-ion cathode coating', 'lithium-ion cathode coating'],
    };
    project.workflow = wf;
    expect(plannedSearchQueries(project)).toEqual(['lithium-ion cathode coating']);

    project.queries = ['  amine CO2  ', '', 'copper catalyst'];
    expect(plannedSearchQueries(project)).toEqual(['amine CO2', 'copper catalyst']);
  });

  it('sends the planned query when search starts with an empty box and no AI key', async () => {
    const project = newProject('锂离子电池正极材料改性', 'step', {
      includeImports: false,
      useS2: false,
      imports: [],
    });
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(String(input));
      seen.push(url.searchParams.get('search') || url.searchParams.get('query.bibliographic') || '');
      if (url.hostname === 'api.openalex.org') return Response.json({ results: [] });
      if (url.hostname === 'api.crossref.org') return Response.json({ message: { items: [] } });
      throw new Error(`Unexpected fetch ${input}`);
    }));

    let saved = project;
    await runThesisWorkflow(
      project,
      'search',
      {
        provider: 'grok',
        baseUrl: 'https://api.x.ai/v1',
        model: 'grok-4.7',
        vision: false,
        apiKey: '',
      },
      '',
      new AbortController().signal,
      async (next) => {
        saved = structuredClone(next);
        return saved;
      },
    );

    expect(saved.queries).toEqual(['锂离子电池正极材料改性']);
    expect(seen).toContain('锂离子电池正极材料改性');
    expect(ensureWorkflow(saved).stageStatuses.search).toBe('failed');
    expect(saved.error).toContain('尚未检索到文献');
  });
});

describe('6-stage thesis workflow, honest quality review, PPTX, dual exports, and skill validator', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('supports source priority reordering, [AI推荐] application, skipping stages, and dirty-edit protection', () => {
    const project = makeSeededProject();
    const wf = ensureWorkflow(project);
    const reordered = reorderSearchSources(wf.searchPlan.sources, 'imported', 'up');
    expect(reordered[1]?.id).toBe('imported');

    const rec = buildHeuristicSearchRecommendation('CO2 电催化还原 铜基催化剂', true);
    expect(rec.sources[0]).toBe('imported');
    const applied = applySearchRecommendation(wf.searchPlan.sources, rec);
    expect(applied[0]?.id).toBe('imported');
    expect(applied[0]?.enabled).toBe(true);

    const skipped = markWorkflowStageSkipped(project, 'visuals');
    expect(ensureWorkflow(skipped).stageStatuses.visuals).toBe('skipped');

    // Dirty edit protection when resetting a stage with preserveOverrides = true vs false
    const edited: Project = {
      ...project,
      workflow: {
        ...wf,
        ingest: {
          cleanedTopic: '用户手动修订的题目',
          objective: '用户目标',
          materialSummaries: [],
          candidateFindings: [],
          dataGaps: [],
          updatedAt: new Date().toISOString(),
          userEdited: true,
        },
      },
    };
    const kept = resetWorkflowStage(edited, 'ingest', true);
    expect(ensureWorkflow(kept).ingest?.cleanedTopic).toBe('用户手动修订的题目');
    const wiped = resetWorkflowStage(edited, 'ingest', false);
    expect(ensureWorkflow(wiped).ingest).toBeNull();
  });

  it('extracts real tables & SVG charts from user CSV data and exports valid .pptx via lazy pptxgenjs', async () => {
    const project = makeSeededProject();
    const tables = extractTablesFromMaterials(project.materials);
    expect(tables).toHaveLength(1);
    expect(tables[0]?.headers).toEqual(['催化剂', '乙烯法拉第效率(%)', '电流密度(mA/cm2)']);
    expect(tables[0]?.rows).toHaveLength(3);

    const figures = extractFiguresFromMaterials(project.materials, tables);
    expect(figures).toHaveLength(1);
    expect(figures[0]?.kind).toBe('chart');
    expect(figures[0]?.data?.map((d) => d.value)).toEqual([28.5, 64.2, 59.1]);

    const svg = renderChartSvg(figures[0]!);
    expect(svg).toContain('<svg');
    expect(svg).toContain('OD-Cu');
    expect(svg).toContain('64.2');

    const slides = buildDefaultSlides(project, tables, figures);
    expect(slides.length).toBeGreaterThanOrEqual(3);
    expect(slides.filter((slide) => slide.figureId).map((slide) => slide.figureId)).toEqual([figures[0]?.id]);
    expect(slides.filter((slide) => slide.tableId)).toHaveLength(1);

    const secondFigure = { ...figures[0]!, id: 'fig-chart-extra', number: '图 2', title: '电流密度对比' };
    const secondTable = { ...tables[0]!, id: 'tbl-extra', number: '表 2', title: '重复实验' };
    const multi = buildDefaultSlides(project, [tables[0]!, secondTable], [figures[0]!, secondFigure]);
    expect(multi.filter((slide) => slide.figureId).map((slide) => slide.figureId)).toEqual([
      figures[0]?.id,
      secondFigure.id,
    ]);
    expect(multi.filter((slide) => slide.tableId).map((slide) => slide.tableId)).toEqual([
      tables[0]?.id,
      secondTable.id,
    ]);

    const pptxBlob = await exportSlidesPptx({
      title: project.topic,
      topic: project.topic,
      slides,
      figures,
      tables,
    });
    const unzipped = unzipSync(new Uint8Array(await pptxBlob.arrayBuffer()));
    expect(Object.keys(unzipped)).toContain('ppt/slides/slide1.xml');
    const slide1Xml = strFromU8(unzipped['ppt/slides/slide1.xml']!);
    expect(slide1Xml).toContain('CO2 电催化还原');
    const chartXml = strFromU8(unzipped['ppt/charts/chart1.xml']!);
    expect(chartXml).toContain('64.2');
    expect(chartXml).toContain('28.5');

    const midnight = await exportSlidesPptx({
      title: project.topic,
      topic: project.topic,
      slides,
      figures,
      tables,
      slideTemplate: { kind: 'preset', id: 'midnight' },
    });
    const darkZip = unzipSync(new Uint8Array(await midnight.arrayBuffer()));
    const darkName = Object.keys(darkZip).find((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name));
    const darkChart = strFromU8(darkZip[darkName!]!);
    expect(darkChart).toContain('64.2');
    expect(darkChart).toContain('EFF5FF');
    expect(darkChart).toContain('23304A');
    expect(darkChart).toContain('BCCCE4');
  });

  it('keeps omitted real figures and tables on an AI deck, ahead of the closing slide', async () => {
    const project = makeSeededProject();
    const tables = extractTablesFromMaterials(project.materials);
    const figures = extractFiguresFromMaterials(project.materials, tables);
    const figure = figures[0]!;
    const table = tables[0]!;
    const extraFigure = { ...figure, id: 'fig-extra', number: '图 2', title: '补充图', caption: '补充图注' };
    const placed = appendUnreferencedVisualSlides([
      { id: 'cover', title: '封面', bullets: ['开场'], speakerNotes: '', layout: 'cover' },
      { id: 'kept', title: '已放置', bullets: [figure.caption], speakerNotes: '', figureId: figure.id, layout: 'visual' },
      { id: 'close', title: '结论', bullets: ['到此为止'], speakerNotes: '', layout: 'summary' },
    ], [figure, extraFigure], [table]);
    expect(placed.map((slide) => slide.id)).toEqual(['cover', 'kept', `slide-fig-${extraFigure.id}`, `slide-tbl-${table.id}`, 'close']);
    expect(placed.filter((slide) => slide.figureId === figure.id)).toHaveLength(1);
    expect(placed.find((slide) => slide.figureId === extraFigure.id)?.bullets).toContain('补充图注');
    expect(placed.find((slide) => slide.tableId === table.id)?.layout).toBe('visual');
    const atEnd = appendUnreferencedVisualSlides([
      { id: 'a', title: '方法', bullets: ['一步'], speakerNotes: '', layout: 'bullets' },
    ], [extraFigure], []);
    expect(atEnd.at(-1)?.figureId).toBe(extraFigure.id);
    const beforeTakeaway = appendUnreferencedVisualSlides([
      { id: 'end', title: '要点', bullets: ['记住'], speakerNotes: '', layout: 'takeaway' },
    ], [], [table]);
    expect(beforeTakeaway.map((slide) => slide.layout)).toEqual(['visual', 'takeaway']);

    const fetchMock = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ slides: [
      { layout: 'cover', title: '铜基催化剂答辩', bullets: ['研究背景'], speakerNotes: '介绍问题。' },
      { layout: 'bullets', title: '方法', bullets: ['只使用已有材料'], speakerNotes: '不补充数字。' },
      { layout: 'visual', title: '已引用的图', bullets: [figure.caption], figureId: figure.id, speakerNotes: '讲解这幅图。' },
      { layout: 'summary', title: '结论', bullets: ['边界仍在'], speakerNotes: '收束。' },
    ] }) } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const save = async (next: Project) => next;
    const config = {
      provider: 'grok' as const,
      baseUrl: 'https://api.x.ai/v1',
      model: 'grok-4.7',
      vision: false,
      apiKey: 'unit-test-key',
    };
    const generated = await runThesisWorkflow(project, 'visuals', config, '', new AbortController().signal, save, { singleStageOnly: true });
    const wf = ensureWorkflow(generated);
    expect(wf.slides.map((slide) => slide.layout)).toEqual(['cover', 'bullets', 'visual', 'visual', 'summary']);
    expect(wf.slides.filter((slide) => slide.figureId === figure.id)).toHaveLength(1);
    expect(wf.slides.find((slide) => slide.tableId === table.id)).toMatchObject({
      layout: 'visual',
      bullets: expect.arrayContaining([expect.stringContaining(table.sourceFile)]),
    });
    expect(wf.slides.at(-1)?.title).toBe('结论');
    expect(wf.slides.at(-2)?.tableId).toBe(table.id);

    const manual = makeSeededProject();
    manual.workflow = {
      ...ensureWorkflow(manual),
      slides: [{ id: 'manual', title: '手改页', bullets: ['只保留作者写的要点'], speakerNotes: '作者备注', layout: 'bullets', userEdited: true }],
    };
    const kept = await runThesisWorkflow(manual, 'visuals', config, '', new AbortController().signal, save, { singleStageOnly: true });
    expect(ensureWorkflow(kept).slides).toEqual(manual.workflow.slides);
  });

  it('runs honest quality review flagging unsupported claims, repeated passages, and missing citations (NO detector evasion)', () => {
    const project = makeSeededProject();
    const repeatedPara =
      '氧化物衍生铜催化剂在碱性电解液中能够显著提升乙烯法拉第效率，该现象与表面晶界位点及局部碱性微环境密切相关 [1]。';
    const uncitedLiteraturePara =
      '已有研究表明不同晶面结构会直接改变中间体吸附能，从而显著影响产物分布，但此处未给出文献编号。';
    const wf = ensureWorkflow(project);
    project.workflow = {
      ...wf,
      thesis: {
        title: '铜基电催化 CO2 还原研究',
        abstractZh: '本文研究铜基催化剂。',
        keywordsZh: ['CO2 还原', '铜基催化剂'],
        bodyMarkdown: [
          '# 铜基电催化 CO2 还原研究',
          '## 1 引言',
          repeatedPara,
          '## 2 研究进展',
          repeatedPara,
          uncitedLiteraturePara,
          '此外还引用了不存在的编号 [99]。',
        ].join('\n\n'),
        corrections: [],
        updatedAt: new Date().toISOString(),
      },
    };

    const report = runDeterministicQualityReview(project);
    expect(report.ethicalNotice).toContain('不提供任何「降AI');
    expect(report.issues.some((i) => i.category === 'citation-error')).toBe(true);
    expect(report.issues.some((i) => i.category === 'unsupported-claim')).toBe(true);
    expect(report.issues.some((i) => i.category === 'missing-citation')).toBe(true);
    expect(report.issues.some((i) => i.category === 'similar-passage')).toBe(true);
    expect(jaccardSimilarity(repeatedPara, repeatedPara)).toBe(1);
  });

  it('passes a Codex draft to Antigravity for review and keeps evidence gaps current in the handoff', async () => {
    const abstractMarker = '[TODO: 补充样本量]';
    const methodsMarker = '[TODO: 补充对照条件]';
    const calledModels: string[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/health')) {
        return Response.json({ ok: true, engine: 'codex', engines: ['codex', 'agy'], vision: false });
      }
      const { model, messages } = JSON.parse(String(init.body));
      expect(url).toBe('http://127.0.0.1:8765/v1/chat/completions');
      calledModels.push(model);
      if (model === 'thesis-cli/agy') {
        expect(messages[0].content).toContain('对照摘要与正文');
        const reviewerInput = JSON.parse(messages[1].content);
        expect(reviewerInput.draftMarkdown).toContain(methodsMarker);
        expect(reviewerInput.abstractZh).toContain(abstractMarker);
        expect(reviewerInput.papers[0]).toMatchObject({ n: 1, title: samplePaper.title });
        return Response.json({ choices: [{ message: { content: '{"summary":"请补充样本量。","issues":[]}' } }] });
      }
      expect(model).toBe('thesis-cli/codex');
      expect(messages[0].content).toContain('先按课题类型梳理论断与证据');
      expect(messages[0].content).toContain('[TODO: 具体需补的证据]');
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        title: '铜基催化剂研究',
        abstractZh: `本文研究铜基催化剂 [99]。${abstractMarker}`,
        keywordsZh: ['铜基催化剂'],
        sections: [{ heading: '3 研究材料与方法', paragraphs: [`已有条件见 [1]。${methodsMarker}`] }],
        corrections: ['核对对照条件。'],
      }) } }] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const defaultConfig: LlmConfig = { provider: 'grok', baseUrl: 'https://api.x.ai/v1', model: 'grok-4.7', vision: false, apiKey: '' };
    const aiRouting: WorkflowAiRouting = {
      routes: { typeset: 'codex', quality: 'agy' },
      bridgeConfig: { provider: 'bridge', baseUrl: 'http://127.0.0.1:8765/v1', model: 'local-cli', vision: false, apiKey: 'test-token' },
    };
    const signal = new AbortController().signal;
    const save = async (next: Project) => next;
    const draft = await runThesisWorkflow(makeSeededProject(), 'typeset', defaultConfig, '', signal, save, { aiRouting });
    const saved = await runThesisWorkflow(
      draft, 'quality', defaultConfig, '', signal, save, { aiRouting },
    );
    expect(calledModels).toEqual(['thesis-cli/codex', 'thesis-cli/agy']);
    const wf = ensureWorkflow(saved);
    expect(wf.stageStatuses.typeset).toBe('done');
    expect(wf.thesis?.abstractZh).toBe(`本文研究铜基催化剂。${abstractMarker}`);
    expect(wf.thesis?.bodyMarkdown).toContain(`[1]。${methodsMarker}`);
    expect(wf.quality?.aiSummary).toBe('请补充样本量。');
    expect(wf.quality?.issues.filter((issue) => issue.category === 'evidence-gap').map((issue) => issue.location))
      .toEqual(['摘要', '3 研究材料与方法']);

    const beforeEdit = buildFormalThesisMarkdown(saved);
    expect(auditDraftAndHandoff({ draftMarkdown: beforeEdit }).warnings).toContain(
      '2 draft [TODO] marker(s) need author evidence or revision.',
    );
    wf.thesis!.abstractZh = '本文研究铜基催化剂。';
    const gaps = getCurrentQualityReview(saved).issues.filter((issue) => issue.category === 'evidence-gap');
    expect(gaps.map((gap) => gap.excerpt)).toEqual([methodsMarker]);
    const handoff = buildAiHandoffJson(saved);
    expect(handoff.leftoverIssues.find((issue) => issue.category === 'evidence-gap')?.excerpt).toBe(methodsMarker);
    expect(handoff.continuationPrompt).toContain(methodsMarker);
    expect(handoff.continuationPrompt).not.toContain(abstractMarker);
  });

  it('requires an explicit routing capability before sharing a draft with a selected CLI', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, engine: 'codex', vision: false }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(resolveWorkflowAi('quality', {
      routes: { quality: 'agy' },
      bridgeConfig: { provider: 'bridge', baseUrl: 'http://127.0.0.1:8765/v1', model: 'local-cli', vision: false, apiKey: 'test-token' },
    }, new AbortController().signal)).rejects.toThrow('未声明支持 Antigravity');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('runs offline workflow stages and exports BOTH 正式版 and AI 协作版 packages cleanly validated by the portable skill script', async () => {
    let saved = makeSeededProject();
    const save = async (next: Project) => {
      saved = structuredClone(next);
      return saved;
    };
    const noKeyConfig = {
      provider: 'grok' as const,
      label: 'Grok',
      baseUrl: 'https://api.x.ai/v1',
      model: 'grok-4.7',
      vision: false,
      isLocal: false,
      openaiCompatible: true,
      apiKey: '',
    };

    // Stub network so Stage 2 search stays 100% deterministic in unit tests.
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input);
      if (url.hostname === 'api.openalex.org') return Response.json({ results: [] });
      if (url.hostname === 'api.crossref.org') return Response.json({ message: { items: [] } });
      throw new Error(`Unexpected fetch ${input}`);
    }));

    // Run all 6 stages offline (auto mode without AI key uses deterministic real-data fallbacks)
    saved.mode = 'auto';
    await runThesisWorkflow(saved, 'ingest', noKeyConfig, '', new AbortController().signal, save);
    const wfDone = ensureWorkflow(saved);
    expect(wfDone.stageStatuses.ingest).toBe('done');
    expect(wfDone.stageStatuses.search).toBe('done');
    expect(wfDone.stageStatuses.typeset).toBe('done');
    expect(wfDone.stageStatuses.visuals).toBe('done');
    expect(wfDone.stageStatuses.quality).toBe('done');
    expect(wfDone.stageStatuses.export).toBe('done');
    expect(wfDone.tables.length).toBeGreaterThan(0);
    expect(wfDone.slides.length).toBeGreaterThan(0);

    // Package 1: 正式版
    const formalZip = unzipSync(new Uint8Array(await (await buildFormalPackageZip(saved)).arrayBuffer()));
    expect(Object.keys(formalZip)).toEqual(
      expect.arrayContaining([
        'thesis-formal.docx',
        'thesis-formal.md',
        'defense-slides.pptx',
        'references-gbt7714.txt',
        'references.bib',
        'references.ris',
      ]),
    );
    const formalMd = buildFormalThesisMarkdown(saved);
    expect(formalMd).toContain('## 参考文献');
    expect(formalMd).toContain('ACS Catalysis');
    const docxEntries = unzipSync(formalZip['thesis-formal.docx']!);
    const docXml = strFromU8(docxEntries['word/document.xml']!);
    expect(docXml).toContain('catalyst-data');
    expect(docXml).toContain('w:tbl'); // Real Word three-line table embedded!
    expect(docXml).toContain('图 1');
    expect(Object.keys(docxEntries).some((name) => name.startsWith('word/media/'))).toBe(false);

    // Package 2: AI 协作版
    const collabZip = unzipSync(new Uint8Array(await (await buildAiCollabPackageZip(saved)).arrayBuffer()));
    expect(Object.keys(collabZip)).toEqual(
      expect.arrayContaining([
        'ai-handoff.json',
        'ai-handoff.md',
        'continuation-prompt.txt',
        'references-gbt7714.txt',
        'references.bib',
      ]),
    );
    const handoff = buildAiHandoffJson(saved);
    expect(handoff.purpose).toBe('transparent-ai-collaboration-handoff');
    expect(handoff.ethicalBoundary.noDetectorOrPlagiarismEvasion).toBe(true);
    expect(handoff.sources).toHaveLength(1);
    expect(handoff.evidenceLinkedClaims).toHaveLength(2);
    expect(handoff.evidenceLinkedClaims[0]?.gateStatus).toBe('supported');
    expect(handoff.evidenceLinkedClaims[1]?.gateStatus).toBe('unsupported');
    expect(handoff.leftoverIssues.length).toBeGreaterThan(0);
    expect(handoff.continuationPrompt).toContain('严禁编造');
    expect(handoff.continuationPrompt).toContain('不提供任何「降AI');

    // Portable Skill validator checks the exported package cleanly
    const auditOk = auditDraftAndHandoff({ draftMarkdown: formalMd, handoffJson: handoff });
    expect(auditOk.ok).toBe(true);
    expect(auditOk.sourceCount).toBe(1);

    // Validator rejects out-of-range citations and leaked credentials
    const auditBad = auditDraftAndHandoff({
      draftMarkdown: '# 标题\n\n## 引言\n\n虚假引用 [42]。',
      handoffJson: { ...handoff, steering: 'sk-1234567890abcdef1234567890' },
    });
    expect(auditBad.ok).toBe(false);
    expect(auditBad.errors.length).toBeGreaterThanOrEqual(2);
  });
});
