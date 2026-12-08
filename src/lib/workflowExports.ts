import { formatBibTeXList } from './bibtex';
import { quotableFromReads, readingSummary } from './deepRead';
import { formatGbtList } from './gbt7714';
import { projectReferences, screenedPapers, type Project } from './pipelineModel';
import { exportSlidesPptx } from './pptxExport';
import { getCurrentQualityReview } from './qualityReview';
import { claimCitation, resultsMarkdown } from './resultsModel';
import { parseReviewSections, verifyReview } from './review';
import { formatRis } from './ris';
import { getSlideTemplate } from './slideTemplates';
import { THESIS_WRITING_HANDOFF } from './thesisWriting';
import {
  DEFAULT_QUALITY_ETHICAL_NOTICE,
  ensureWorkflow,
  type QualityIssue,
  type WorkflowFigure,
  type WorkflowSlide,
  type WorkflowTable,
} from './workflowModel';

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; type: 'png' | 'jpg' | 'gif' } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/i);
  if (!match?.[1] || !match[2]) return null;
  const rawType = match[1].toLowerCase();
  const type = rawType === 'jpeg' ? 'jpg' : (rawType as 'png' | 'jpg' | 'gif');
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, type };
  } catch {
    return null;
  }
}

function tableToMarkdown(table: WorkflowTable): string {
  const headerLine = `| ${table.headers.map((h) => h.replace(/\|/g, '\\|')).join(' | ')} |`;
  const sepLine = `| ${table.headers.map(() => '---').join(' | ')} |`;
  const bodyLines = table.rows.map(
    (row) => `| ${table.headers.map((_, i) => (row[i] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`,
  );
  return [
    `**${table.number} ${table.title}**`,
    '',
    headerLine,
    sepLine,
    ...bodyLines,
    ...(table.note ? ['', `*注：${table.note}*`] : []),
  ].join('\n');
}

/**
 * Builds the clean thesis-like Markdown for the 正式版 (Formal Package).
 */
export function buildFormalThesisMarkdown(project: Project): string {
  const wf = ensureWorkflow(project);
  const selected = screenedPapers(project);
  const refs = projectReferences(project);
  const title = wf.thesis?.title?.trim() || project.topic || '毕业论文草稿';
  const rawBody = (wf.thesis?.bodyMarkdown || project.review?.text || '').trim();
  const verifiedBody = rawBody ? verifyReview(rawBody, selected.length ? selected : refs).text : '';

  const parts: string[] = [`# ${title}`];
  const readNotes = refs
    .map((paper, index) => `[${index + 1}] ${readingSummary(project.deepReads?.[paper.id])}`)
    .filter((line) => !line.includes('未做深度阅读'));
  if (readNotes.length) parts.push(`## 深度阅读范围\n\n${readNotes.join('\n')}`);

  if (wf.thesis?.abstractZh.trim()) {
    parts.push(`## 摘要\n\n${wf.thesis.abstractZh.trim()}`);
  }
  if (wf.thesis?.keywordsZh.length) {
    parts.push(`**关键词**：${wf.thesis.keywordsZh.join('；')}`);
  }

  if (verifiedBody) {
    // Strip leading H1 if duplicated with thesis title
    const cleanedBody = verifiedBody.replace(/^#\s+[^\n]+\n*/, '').trim();
    if (cleanedBody) parts.push(cleanedBody);
  } else if (project.results) {
    parts.push(resultsMarkdown(project.results, refs, quotableFromReads(project.deepReads)));
  } else if (wf.ingest?.candidateFindings.length) {
    parts.push(
      `## 阶段性研究要点（来自已整理原始材料）\n\n${wf.ingest.candidateFindings.map((f) => `- ${f}`).join('\n')}`,
    );
  }

  if (wf.tables.length > 0) {
    parts.push(`## 结构化数据表\n\n${wf.tables.map(tableToMarkdown).join('\n\n')}`);
  }

  if (wf.figures.length > 0) {
    const figLines = wf.figures.map(
      (fig) =>
        `### ${fig.number} ${fig.title}\n\n- 图注：${fig.caption}\n- 建议插入位置：${fig.placement}\n- 来源：${fig.sourceFile}`,
    );
    parts.push(`## 图表清单\n\n${figLines.join('\n\n')}`);
  }

  if (refs.length > 0) {
    parts.push(`## 参考文献\n\n${formatGbtList(refs).replace(/\n/g, '\n\n')}`);
  }

  return `${parts.join('\n\n')}\n`;
}

/**
 * Builds the clean thesis-like DOCX for the 正式版 (Formal Package) with:
 * - Chinese thesis title, abstract, keywords, numbered headings
 * - Superscript [n] verified citations
 * - Academic three-line tables (三线表)
 * - Embedded user figure images (PNG/JPEG/GIF)
 * - GB/T 7714-2015 reference list
 */
export async function buildFormalThesisDocx(project: Project): Promise<Blob> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    HeadingLevel,
    ImageRun,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');

  const wf = ensureWorkflow(project);
  const selected = screenedPapers(project);
  const refs = projectReferences(project);
  const title = wf.thesis?.title?.trim() || project.topic || '毕业论文草稿';
  const rawBody = (wf.thesis?.bodyMarkdown || project.review?.text || '').trim();
  const verifiedBody = rawBody
    ? verifyReview(rawBody, selected.length ? selected : refs).text.replace(/^#\s+[^\n]+\n*/, '').trim()
    : '';

  const headings = [
    HeadingLevel.TITLE,
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
  ];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const children: any[] = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
    }),
  ];

  if (wf.thesis?.abstractZh.trim()) {
    children.push(
      new Paragraph({ text: '摘 要', heading: HeadingLevel.HEADING_1, spacing: { before: 160, after: 120 } }),
      new Paragraph({
        children: [new TextRun({ text: wf.thesis.abstractZh.trim() })],
        spacing: { after: 160, line: 360 },
      }),
    );
  }
  if (wf.thesis?.keywordsZh.length) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: '关键词：', bold: true }),
          new TextRun({ text: wf.thesis.keywordsZh.join('；') }),
        ],
        spacing: { after: 240, line: 360 },
      }),
    );
  }

  const bodySource = verifiedBody || (project.results ? resultsMarkdown(project.results, refs, quotableFromReads(project.deepReads)) : '');
  for (const line of bodySource.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading?.[1] && heading[2]) {
      children.push(
        new Paragraph({
          text: heading[2],
          heading: headings[Math.min(heading[1].length, headings.length - 1)],
          spacing: { before: 200, after: 120 },
        }),
      );
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    children.push(
      new Paragraph({
        children: (bullet?.[1] ?? line)
          .split(/(\*\*[^*]+\*\*|\[\d+\](?=\S|\s|$))/)
          .filter(Boolean)
          .map(
            (text) =>
              new TextRun({
                text: text.replace(/^\*\*|\*\*$/g, ''),
                bold: text.startsWith('**'),
                superScript: /^\[\d+\]$/.test(text) && !/^\[\d+\] /.test(line),
              }),
          ),
        ...(bullet ? { bullet: { level: 0 } } : {}),
        spacing: { after: 140, line: 360 },
      }),
    );
  }

  // Academic three-line tables (三线表)
  if (wf.tables.length > 0) {
    children.push(
      new Paragraph({ text: '结构化数据表', heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 } }),
    );
    const noneBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const topThick = { style: BorderStyle.SINGLE, size: 12, color: '1C1C1C' };
    const midThin = { style: BorderStyle.SINGLE, size: 6, color: '1C1C1C' };
    for (const table of wf.tables) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `${table.number}  ${table.title}`, bold: true })],
          alignment: AlignmentType.CENTER,
          spacing: { before: 160, after: 80 },
        }),
      );
      const headerRow = new TableRow({
        tableHeader: true,
        children: table.headers.map(
          (header) =>
            new TableCell({
              borders: { top: topThick, bottom: midThin, left: noneBorder, right: noneBorder },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: header, bold: true, size: 21 })],
                  alignment: AlignmentType.CENTER,
                }),
              ],
            }),
        ),
      });
      const dataRows = table.rows.map(
        (row, rIdx) =>
          new TableRow({
            children: table.headers.map(
              (_, cIdx) =>
                new TableCell({
                  borders: {
                    top: noneBorder,
                    bottom: rIdx === table.rows.length - 1 ? topThick : noneBorder,
                    left: noneBorder,
                    right: noneBorder,
                  },
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: row[cIdx] ?? '', size: 20 })],
                      alignment: cIdx === 0 ? AlignmentType.LEFT : AlignmentType.CENTER,
                    }),
                  ],
                }),
            ),
          }),
      );
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...dataRows],
        }),
      );
      if (table.note) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: `注：${table.note}`, size: 18, italics: true })],
            spacing: { before: 60, after: 180 },
          }),
        );
      }
    }
  }

  // Embedded figures & captions
  if (wf.figures.length > 0) {
    children.push(
      new Paragraph({ text: '图表', heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 } }),
    );
    for (const fig of wf.figures) {
      const decoded = fig.imageDataUrl ? dataUrlToBytes(fig.imageDataUrl) : null;
      if (decoded) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                data: decoded.bytes,
                type: decoded.type,
                transformation: { width: 480, height: 300 },
              }),
            ],
            spacing: { before: 140, after: 80 },
          }),
        );
      }
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: `${fig.number}  ${fig.title}`, bold: true, size: 21 })],
          spacing: { after: 60 },
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: `${fig.caption}（来源：${fig.sourceFile}）`, size: 19 })],
          spacing: { after: 180 },
        }),
      );
    }
  }

  // GB/T 7714 References
  if (refs.length > 0) {
    children.push(
      new Paragraph({ text: '参考文献', heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 } }),
    );
    for (const line of formatGbtList(refs).split(/\r?\n/).filter(Boolean)) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: line, size: 21 })],
          spacing: { after: 100, line: 320 },
        }),
      );
    }
  }

  return Packer.toBlob(
    new Document({
      styles: {
        default: {
          document: {
            run: { font: { ascii: 'Times New Roman', eastAsia: '宋体' }, size: 24 },
          },
        },
      },
      sections: [{ children }],
    }),
  );
}

export interface AiHandoffPackage {
  schemaVersion: '1.0.0';
  purpose: 'transparent-ai-collaboration-handoff';
  exportedAt: string;
  ethicalBoundary: {
    noFabricatedReferences: true;
    noDetectorOrPlagiarismEvasion: true;
    note: string;
  };
  topic: string;
  steering: string;
  workflowStageStatuses: Record<string, string>;
  ingestedMaterials: Array<{
    name: string;
    hasImage: boolean;
    warning?: string;
    normalizedSummary?: string;
    dataGaps?: string[];
  }>;
  sources: Array<{
    number: number;
    id: string;
    title: string;
    authors: string[];
    year: number | null;
    venue: string;
    doi: string | null;
    citations: number | null;
    sources: string[];
    oaUrl: string | null;
    pdfUrl: string | null;
    gbt7714: string;
  }>;
  evidenceLinkedClaims: Array<{
    statement: string;
    gateStatus: 'supported' | 'contrasted' | 'unsupported';
    matches: Array<{
      referenceNumber: number;
      paperId: string;
      relation: 'supports' | 'contrasts';
      verbatimAbstractQuote: string;
      reason: string;
    }>;
  }>;
  outline: Array<{
    heading: string;
    charCount: number;
    citedNumbers: number[];
  }>;
  tables: Array<{ number: string; title: string; headers: string[]; rowCount: number; sourceFile: string }>;
  figures: Array<{ number: string; title: string; kind: WorkflowFigure['kind']; caption: string; sourceFile: string }>;
  slides: Array<{ title: string; bullets: string[]; layout: WorkflowSlide['layout'] }>;
  slideTemplate?: ReturnType<typeof getSlideTemplate>;
  leftoverIssues: Array<Pick<QualityIssue, 'category' | 'severity' | 'location' | 'excerpt' | 'detail' | 'honestGuidance'>>;
  continuationPrompt: string;
}

export function buildContinuationPrompt(project: Project, leftoverIssues: readonly QualityIssue[]): string {
  const wf = ensureWorkflow(project);
  const refs = projectReferences(project);
  const body = (wf.thesis?.bodyMarkdown || project.review?.text || '').trim();
  const parsed = body ? parseReviewSections(body) : null;
  const slideTemplate = getSlideTemplate(wf.slideTemplate);
  const issueLines = leftoverIssues.length
    ? leftoverIssues
        .slice(0, 10)
        .map((i, idx) => `${idx + 1}. [${i.severity}/${i.category}] ${i.location}：${i.category === 'evidence-gap' ? i.excerpt : i.detail}（建议：${i.honestGuidance}）`)
        .join('\n')
    : '暂无未解决的质量审校条目。';

  return [
    '你正在接手一个透明的中文毕业论文协作上下文（来自「毕设文献助手」导出的 AI 协作版交接包，请结合附带的 ai-handoff.json 与 thesis-formal.md 一起阅读）。',
    '',
    '【课题与目标】',
    `- 课题：${project.topic}`,
    ...(wf.ingest?.objective ? [`- 研究目标：${wf.ingest.objective}`] : []),
    ...(project.steering?.trim() ? [`- 作者当前特别要求：${project.steering.trim()}`] : []),
    '',
    '【已有基础】',
    `- 已核验真实文献：${refs.length} 篇（编号 [1]–[${refs.length}]，见 ai-handoff.json 的 sources 字段）`,
    ...refs.map((paper, index) => `- [${index + 1}] ${readingSummary(project.deepReads?.[paper.id])}`),
    `- 当前论文大纲：${parsed?.sections.map((s) => s.heading).join(' / ') || '尚未分节'}`,
    `- 已整理图表：${wf.tables.length} 张三线表、${wf.figures.length} 幅图、${wf.slides.length} 页答辩 PPT`,
    ...(wf.slideTemplate || wf.slides.length ? [
      `- PPT 模板：${slideTemplate.name}。${slideTemplate.styleBrief}`,
      ...('sourceUrl' in slideTemplate ? [`- 排版参考链接：${slideTemplate.sourceUrl}`] : []),
    ] : []),
    '',
    '【尚未处理的诚实质量问题（请优先协助作者完善）】',
    issueLines,
    '',
    '【硬性学术规范约束（必须遵守）】',
    '1. 严格只能引用 sources 中真实存在的文献编号 [1]–[' + refs.length + ']，严禁编造任何论文、作者、年份、DOI 或实验数据。',
    '2. 缺少文献支撑的论断必须明确标注「无文献支撑」或提示作者补充检索，绝不伪造引文。',
    '3. 不提供任何「降AI / 绕过 AI 检测器」或「规避查重系统」的改写；只以提升论证严谨性、逻辑清晰度、术语规范与引文准确性为目标。',
    '4. 修改任何段落时保留作者原有的准确 [n] 引用与原始实验数据。',
    THESIS_WRITING_HANDOFF,
  ].join('\n');
}

/**
 * Builds the structured JSON for the AI 协作版 (AI Collaboration Handoff Package).
 * Strictly excludes any API keys or credentials.
 */
export function buildAiHandoffJson(project: Project): AiHandoffPackage {
  const wf = ensureWorkflow(project);
  const refs = projectReferences(project);
  const gbtLines = refs.length ? formatGbtList(refs).split(/\r?\n/).filter(Boolean) : [];
  const quality = getCurrentQualityReview(project);
  const leftover = quality.issues.filter((item) => !item.resolved);

  const body = (wf.thesis?.bodyMarkdown || project.review?.text || '').trim();
  const parsed = body ? parseReviewSections(body) : null;
  const outline = (parsed?.sections ?? []).map((sec) => {
    const citedNumbers = [
      ...new Set(
        [...sec.body.matchAll(/\[(\d+)\]/g)]
          .map((m) => Number(m[1]))
          .filter((n) => n >= 1 && n <= refs.length),
      ),
    ].sort((a, b) => a - b);
    return {
      heading: sec.heading,
      charCount: sec.body.length,
      citedNumbers,
    };
  });

  const summaryByMatId = new Map((wf.ingest?.materialSummaries ?? []).map((item) => [item.materialId, item]));
  const ingestedMaterials = project.materials.map((mat) => {
    const norm = summaryByMatId.get(mat.id);
    return {
      name: mat.name,
      hasImage: Boolean(mat.image),
      ...(mat.warning ? { warning: mat.warning } : {}),
      ...(norm ? { normalizedSummary: norm.normalizedSummary, dataGaps: norm.dataGaps } : {}),
    };
  });

  const evidenceLinkedClaims = (project.results?.claims ?? []).map((claim) => {
    const checked = claimCitation(claim, refs, quotableFromReads(project.deepReads));
    return {
      statement: claim.statement,
      gateStatus: checked.gateStatus,
      matches: checked.matches.map((m) => ({
        referenceNumber: m.number,
        paperId: m.paperId,
        relation: m.relation,
        verbatimAbstractQuote: m.quote,
        reason: m.reason,
      })),
    };
  });

  return {
    schemaVersion: '1.0.0',
    purpose: 'transparent-ai-collaboration-handoff',
    exportedAt: new Date().toISOString(),
    ethicalBoundary: {
      noFabricatedReferences: true,
      noDetectorOrPlagiarismEvasion: true,
      note: DEFAULT_QUALITY_ETHICAL_NOTICE,
    },
    topic: project.topic,
    steering: project.steering ?? '',
    workflowStageStatuses: { ...wf.stageStatuses },
    ingestedMaterials,
    sources: refs.map((paper, idx) => ({
      number: idx + 1,
      id: paper.id,
      title: paper.title,
      authors: paper.authors.map((a) => a.displayName),
      year: paper.year,
      venue: paper.venue,
      doi: paper.doi,
      citations: paper.citations,
      sources: [...paper.sources],
      oaUrl: paper.oaUrl,
      pdfUrl: paper.pdfUrl ?? null,
      gbt7714: gbtLines[idx] ?? '',
    })),
    evidenceLinkedClaims,
    outline,
    tables: wf.tables.map((t) => ({
      number: t.number,
      title: t.title,
      headers: t.headers,
      rowCount: t.rows.length,
      sourceFile: t.sourceFile,
    })),
    figures: wf.figures.map((f) => ({
      number: f.number,
      title: f.title,
      kind: f.kind,
      caption: f.caption,
      sourceFile: f.sourceFile,
    })),
    slides: wf.slides.map((s) => ({
      title: s.title,
      bullets: s.bullets,
      layout: s.layout,
    })),
    ...(wf.slideTemplate || wf.slides.length ? { slideTemplate: getSlideTemplate(wf.slideTemplate) } : {}),
    leftoverIssues: leftover.map(({ category, severity, location, excerpt, detail, honestGuidance }) => ({
      category,
      severity,
      location,
      excerpt,
      detail,
      honestGuidance,
    })),
    continuationPrompt: buildContinuationPrompt(project, leftover),
  };
}

export function buildAiHandoffMarkdown(project: Project): string {
  const pkg = buildAiHandoffJson(project);
  const lines: string[] = [
    `# AI 协作交接包 · ${pkg.topic}`,
    '',
    `> 用途：面向 Gemini / Grok / ChatGPT / Codex / Claude 等智能体的透明学术协作上下文（导出时间：${pkg.exportedAt}）。`,
    `> 学术边界：${pkg.ethicalBoundary.note}`,
    '',
    '## 1. 课题与大纲结构',
    ...(pkg.outline.length
      ? pkg.outline.map(
          (sec, idx) =>
            `- ${idx + 1}. **${sec.heading}**（约 ${sec.charCount} 字，引用：${sec.citedNumbers.map((n) => `[${n}]`).join('') || '无'}）`,
        )
      : ['- 尚未生成分节大纲。']),
    '',
    `## 2. 已核验真实文献源（共 ${pkg.sources.length} 篇）`,
    ...(pkg.sources.length
      ? pkg.sources.map(
          (s) =>
            `- [${s.number}] ${s.gbt7714 || s.title}（来源：${s.sources.join('/')}，被引次数：${s.citations ?? '不详'}${s.doi ? `，DOI: ${s.doi}` : ''}）`,
        )
      : ['- 暂无已纳入文献。']),
    '',
    `## 3. 证据门控论断（共 ${pkg.evidenceLinkedClaims.length} 条）`,
    ...(pkg.evidenceLinkedClaims.length
      ? pkg.evidenceLinkedClaims.map((claim, idx) => {
          const matchText = claim.matches.length
            ? claim.matches
                .map((m) => `  - [${m.referenceNumber}] (${m.relation}): "${m.verbatimAbstractQuote}" — ${m.reason}`)
                .join('\n')
            : '  - 无文献支撑';
          return `- 论断 ${idx + 1} [${claim.gateStatus}]：${claim.statement}\n${matchText}`;
        })
      : ['- 暂无单独匹配的结果讨论论断。']),
    '',
    `## 4. 尚未解决的诚实质量问题（共 ${pkg.leftoverIssues.length} 项）`,
    ...(pkg.leftoverIssues.length
      ? pkg.leftoverIssues.map(
          (issue, idx) =>
            `- ${idx + 1}. [${issue.severity} / ${issue.category}] **${issue.location}**：${issue.detail}\n  - 摘录：${issue.excerpt}\n  - 修改建议：${issue.honestGuidance}`,
        )
      : ['- 当前无未处理的质量审校问题。']),
    '',
    '## 5. 可直接粘贴的续写协作提示词（Continuation Prompt）',
    '',
    '```text',
    pkg.continuationPrompt,
    '```',
    '',
  ];
  return lines.join('\n');
}

async function zipEntries(entries: Record<string, Uint8Array>): Promise<Blob> {
  const { zip } = await import('fflate');
  return new Promise((resolve, reject) => {
    zip(entries, { level: 6 }, (error, data) => {
      if (error) reject(error);
      else resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
    });
  });
}

/**
 * Package 1: 正式版 (Formal Thesis Package ZIP)
 * Contains clean thesis DOCX + MD, optional defense PPTX, and GB/T 7714 / BibTeX / RIS references.
 */
export async function buildFormalPackageZip(project: Project): Promise<Blob> {
  const { strToU8 } = await import('fflate');
  const wf = ensureWorkflow(project);
  const refs = projectReferences(project);
  const formalMd = buildFormalThesisMarkdown(project);
  const formalDocx = await buildFormalThesisDocx(project);

  const entries: Record<string, Uint8Array> = {
    'thesis-formal.md': strToU8(formalMd),
    'thesis-formal.docx': new Uint8Array(await formalDocx.arrayBuffer()),
    'references-gbt7714.txt': strToU8(formatGbtList(refs)),
    'references.bib': strToU8(formatBibTeXList(refs)),
    'references.ris': strToU8(formatRis(refs)),
  };

  if (wf.slides.length > 0) {
    const pptx = await exportSlidesPptx({
      title: wf.thesis?.title || project.topic,
      topic: project.topic,
      slides: wf.slides,
      figures: wf.figures,
      tables: wf.tables,
      slideTemplate: wf.slideTemplate,
    });
    entries['defense-slides.pptx'] = new Uint8Array(await pptx.arrayBuffer());
  }

  return zipEntries(entries);
}

/**
 * Package 2: AI 协作版 (Transparent AI Collaboration Package ZIP)
 * Contains structured ai-handoff.json, human-readable ai-handoff.md, ready continuation-prompt.txt,
 * and verified BibTeX/GB/T 7714 references.
 */
export async function buildAiCollabPackageZip(project: Project): Promise<Blob> {
  const { strToU8 } = await import('fflate');
  const refs = projectReferences(project);
  const handoff = buildAiHandoffJson(project);
  const handoffMd = buildAiHandoffMarkdown(project);

  const entries: Record<string, Uint8Array> = {
    'ai-handoff.json': strToU8(JSON.stringify(handoff, null, 2)),
    'ai-handoff.md': strToU8(handoffMd),
    'continuation-prompt.txt': strToU8(handoff.continuationPrompt),
    'references-gbt7714.txt': strToU8(formatGbtList(refs)),
    'references.bib': strToU8(formatBibTeXList(refs)),
  };

  return zipEntries(entries);
}
