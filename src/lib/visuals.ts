import { projectReferences, type Project } from './pipelineModel';
import { parseReviewSections } from './review';
import type { ResultMaterial } from './resultsModel';
import {
  ensureWorkflow,
  type ChartDatum,
  type WorkflowFigure,
  type WorkflowSlide,
  type WorkflowTable,
} from './workflowModel';

function parseNumericCell(value: string): number | null {
  const cleaned = value.trim().replace(/,/g, '').replace(/%$/, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Deterministically extracts structured academic tables from uploaded CSV/XLSX materials
 * (already parsed into tab-separated blocks by loadMaterial). Never invents numbers.
 */
export function extractTablesFromMaterials(materials: readonly ResultMaterial[]): WorkflowTable[] {
  const tables: WorkflowTable[] = [];
  let tableIdx = 1;

  for (const material of materials) {
    if (!material.text.trim()) continue;
    const blocks = material.text.split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line) => line.trim().length > 0);
      if (lines.length < 2) continue;

      let sheetTitle = material.name.replace(/\.[^.]+$/, '');
      let startIndex = 0;
      const sheetHeader = lines[0]?.match(/^工作表[：:]\s*([^\s（(]+)/);
      if (sheetHeader?.[1]) {
        sheetTitle = `${material.name.replace(/\.[^.]+$/, '')} · ${sheetHeader[1]}`;
        startIndex = 1;
      }

      const dataLines = lines.slice(startIndex).filter((line) => line.includes('\t'));
      if (dataLines.length < 2) continue;

      const parsedRows = dataLines.map((line) => line.split('\t').map((cell) => cell.trim()));
      const headers = parsedRows[0] ?? [];
      if (headers.length < 2) continue;

      const rows = parsedRows
        .slice(1, 21)
        .map((row) => headers.map((_, colIdx) => row[colIdx] ?? ''))
        .filter((row) => row.some((cell) => cell.length > 0));
      if (!rows.length) continue;

      tables.push({
        id: `tbl-${material.id}-${tableIdx}`,
        number: `表 ${tableIdx}`,
        title: `${sheetTitle} 数据汇总`,
        headers,
        rows,
        note: `数据来源：用户上传文件 ${material.name}（前 ${rows.length} 行，未改动原始数值）。`,
        sourceFile: material.name,
      });
      tableIdx += 1;
    }
  }

  return tables;
}

/**
 * Builds figures from (a) user-uploaded images and (b) real numeric columns of extracted tables.
 * Never fabricates chart values.
 */
export function extractFiguresFromMaterials(
  materials: readonly ResultMaterial[],
  tables: readonly WorkflowTable[],
): WorkflowFigure[] {
  const figures: WorkflowFigure[] = [];
  let figIdx = 1;

  for (const material of materials) {
    if (!material.image) continue;
    const baseName = material.name.replace(/\.[^.]+$/, '');
    figures.push({
      id: `fig-img-${material.id}`,
      number: `图 ${figIdx}`,
      title: baseName,
      caption: material.text.trim() || `${baseName}（来自用户上传图片，请补充单位与实验条件说明）`,
      kind: 'uploaded',
      imageDataUrl: material.image,
      sourceFile: material.name,
      placement: '结果与讨论',
    });
    figIdx += 1;
  }

  for (const table of tables) {
    if (table.headers.length < 2 || table.rows.length < 2) continue;
    // Find first numeric column (skipping column 0 which is typically the category/label).
    let numericCol = -1;
    for (let c = 1; c < table.headers.length; c += 1) {
      const validNums = table.rows.filter((r) => parseNumericCell(r[c] ?? '') !== null).length;
      if (validNums >= Math.max(2, Math.ceil(table.rows.length * 0.6))) {
        numericCol = c;
        break;
      }
    }
    if (numericCol < 0) continue;

    const data: ChartDatum[] = [];
    for (const row of table.rows.slice(0, 12)) {
      const val = parseNumericCell(row[numericCol] ?? '');
      const label = (row[0] ?? '').trim();
      if (val !== null && label) {
        data.push({ label: label.slice(0, 22), value: val });
      }
    }
    if (data.length < 2) continue;

    const xLabel = table.headers[0] || '分组';
    const yLabel = table.headers[numericCol] || '数值';
    figures.push({
      id: `fig-chart-${table.id}`,
      number: `图 ${figIdx}`,
      title: `${table.title}（${yLabel} 对比）`,
      caption: `依据 ${table.sourceFile} 实测数据绘制的 ${xLabel}—${yLabel} 对比图（共 ${data.length} 组真实数据点）。`,
      kind: 'chart',
      chartType: 'bar',
      xLabel,
      yLabel,
      data,
      sourceFile: table.sourceFile,
      placement: '结果与讨论',
    });
    figIdx += 1;
  }

  return figures;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Renders a clean, publication-friendly SVG bar/line chart from real user data
 * using the app's light neutral + accent palette.
 */
export function renderChartSvg(figure: WorkflowFigure): string {
  const data = figure.data ?? [];
  const width = 680;
  const height = 360;
  const padLeft = 72;
  const padRight = 28;
  const padTop = 50;
  const padBottom = 68;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(...data.map((d) => d.value), 0);
  const minVal = Math.min(...data.map((d) => d.value), 0);
  const span = maxVal - minVal || 1;
  const yOf = (val: number) => padTop + plotH - ((val - minVal) / span) * plotH;
  const zeroY = yOf(0);

  const ticks = 4;
  const gridLines: string[] = [];
  for (let i = 0; i <= ticks; i += 1) {
    const val = minVal + (span * i) / ticks;
    const y = yOf(val);
    gridLines.push(
      `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#e5e5e5" stroke-width="1" />`,
      `<text x="${padLeft - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#555555">${Number(val.toFixed(2))}</text>`,
    );
  }

  const shapes: string[] = [];
  const labels: string[] = [];
  if (figure.chartType === 'line') {
    const pts = data.map((d, i) => {
      const x = padLeft + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
      const y = yOf(d.value);
      return { x, y, d };
    });
    const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    shapes.push(`<path d="${path}" fill="none" stroke="#1680f3" stroke-width="2.5" />`);
    for (const p of pts) {
      shapes.push(
        `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#1680f3" stroke="#ffffff" stroke-width="1.5" />`,
        `<text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" font-size="11" fill="#1c1c1c">${p.d.value}</text>`,
      );
      labels.push(
        `<text x="${p.x.toFixed(1)}" y="${height - padBottom + 20}" text-anchor="middle" font-size="11" fill="#333333">${escapeXml(p.d.label.slice(0, 12))}</text>`,
      );
    }
  } else {
    const slotW = plotW / Math.max(data.length, 1);
    const barW = Math.min(54, slotW * 0.62);
    data.forEach((d, i) => {
      const cx = padLeft + slotW * i + slotW / 2;
      const yVal = yOf(d.value);
      const yTop = Math.min(yVal, zeroY);
      const barH = Math.max(2, Math.abs(zeroY - yVal));
      shapes.push(
        `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="#1680f3" fill-opacity="0.88" />`,
        `<text x="${cx.toFixed(1)}" y="${(yTop - 6).toFixed(1)}" text-anchor="middle" font-size="11" fill="#1c1c1c">${d.value}</text>`,
      );
      labels.push(
        `<text x="${cx.toFixed(1)}" y="${height - padBottom + 20}" text-anchor="middle" font-size="11" fill="#333333">${escapeXml(d.label.slice(0, 12))}</text>`,
      );
    });
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(figure.title)}">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" />`,
    `<text x="${width / 2}" y="28" text-anchor="middle" font-size="15" font-weight="600" fill="#1c1c1c">${escapeXml(`${figure.number} ${figure.title}`)}</text>`,
    ...gridLines,
    `<line x1="${padLeft}" y1="${padTop}" x2="${padLeft}" y2="${height - padBottom}" stroke="#1c1c1c" stroke-width="1.2" />`,
    `<line x1="${padLeft}" y1="${height - padBottom}" x2="${width - padRight}" y2="${height - padBottom}" stroke="#1c1c1c" stroke-width="1.2" />`,
    ...shapes,
    ...labels,
    figure.xLabel
      ? `<text x="${padLeft + plotW / 2}" y="${height - 14}" text-anchor="middle" font-size="12" fill="#555555">${escapeXml(figure.xLabel)}</text>`
      : '',
    figure.yLabel
      ? `<text x="18" y="${padTop + plotH / 2}" text-anchor="middle" font-size="12" fill="#555555" transform="rotate(-90 18 ${padTop + plotH / 2})">${escapeXml(figure.yLabel)}</text>`
      : '',
    '</svg>',
  ]
    .filter(Boolean)
    .join('');
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Generates a realistic, editable defense PPT slide deck grounded in real project sections,
 * tables, figures, and verified references. Never invents data or citations.
 */
export function buildDefaultSlides(
  project: Project,
  tables: readonly WorkflowTable[],
  figures: readonly WorkflowFigure[],
): WorkflowSlide[] {
  const wf = ensureWorkflow(project);
  const refs = projectReferences(project);
  const thesisTitle = wf.thesis?.title?.trim() || project.topic || '毕业论文汇报';
  const bodyMd = wf.thesis?.bodyMarkdown || project.review?.text || '';
  const parsed = bodyMd.trim() ? parseReviewSections(bodyMd) : null;

  const slides: WorkflowSlide[] = [
    {
      id: 'slide-cover',
      title: thesisTitle,
      bullets: [
        `研究课题：${project.topic}`,
        `已核验文献：${refs.length} 篇（GB/T 7714-2015）`,
        `原始材料：${project.materials.length} 份 · 结构化表 ${tables.length} 张 · 图 ${figures.length} 幅`,
      ],
      speakerNotes: '开场简要介绍研究课题背景、核心研究问题与汇报结构。',
      layout: 'cover',
    },
  ];

  if (wf.ingest?.objective || wf.ingest?.candidateFindings.length) {
    slides.push({
      id: 'slide-objective',
      title: '研究背景与核心问题',
      bullets: [
        ...(wf.ingest.objective ? [wf.ingest.objective] : []),
        ...wf.ingest.candidateFindings.slice(0, 4),
      ].slice(0, 5),
      speakerNotes: '结合已整理的研究材料，说明本课题的研究目标与拟解决的关键问题。',
      layout: 'bullets',
    });
  }

  if (parsed && parsed.sections.length > 0) {
    for (const [idx, sec] of parsed.sections.slice(0, 4).entries()) {
      const snippets = sec.body
        .split(/\n{2,}/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 3)
        .map((p) => (p.length > 90 ? `${p.slice(0, 90)}…` : p));
      slides.push({
        id: `slide-sec-${idx + 1}`,
        title: sec.heading,
        bullets: snippets.length ? snippets : ['（请补充本节核心汇报要点）'],
        speakerNotes: `围绕「${sec.heading}」展开讲解，确保提及的结论均有真实文献 [n] 或实验数据支撑。`,
        layout: 'bullets',
      });
    }
  }

  for (const figure of figures.slice(0, 6)) {
    slides.push({
      id: `slide-fig-${figure.id}`,
      title: `${figure.number} · ${figure.title}`,
      bullets: [
        figure.caption,
        `数据/图片来源：${figure.sourceFile}`,
      ],
      speakerNotes: '结合图表说明关键趋势、对比条件与实验边界。',
      figureId: figure.id,
      layout: 'visual',
    });
  }

  for (const table of tables.slice(0, 4)) {
    slides.push({
      id: `slide-tbl-${table.id}`,
      title: `${table.number} · ${table.title}`,
      bullets: [
        `包含 ${table.headers.length} 列 × ${table.rows.length} 行真实数据`,
        table.note,
      ],
      speakerNotes: '重点解读表格中的关键指标差异与统计/实验范围。',
      tableId: table.id,
      layout: 'visual',
    });
  }

  slides.push({
    id: 'slide-summary',
    title: '结论、局限与致谢',
    bullets: [
      ...(wf.ingest?.dataGaps.length
        ? [`待补充边界/数据：${wf.ingest.dataGaps[0]}`]
        : ['已核验所有关键引文编号与原始数据来源']),
      `参考文献共 ${refs.length} 篇（全部来自开放元数据或用户导入题录）`,
      '感谢各位评审老师聆听，敬请批评指正！',
    ],
    speakerNotes: '总结主要研究发现与当前局限，回应评委可能关注的方法与数据边界问题。',
    layout: 'summary',
  });

  return slides;
}

/**
 * After an AI deck replaces the slides, keep every real figure and table that the model did not place.
 * A closing summary or takeaway stays last. Already referenced ids and hand-edited decks are not touched here.
 */
export function appendUnreferencedVisualSlides(
  slides: readonly WorkflowSlide[],
  figures: readonly WorkflowFigure[],
  tables: readonly WorkflowTable[],
): WorkflowSlide[] {
  const usedFigures = new Set(slides.flatMap((slide) => (slide.figureId ? [slide.figureId] : [])));
  const usedTables = new Set(slides.flatMap((slide) => (slide.tableId ? [slide.tableId] : [])));
  const extras: WorkflowSlide[] = [
    ...figures.filter((figure) => !usedFigures.has(figure.id)).map((figure) => ({
      id: `slide-fig-${figure.id}`,
      title: `${figure.number} · ${figure.title}`.slice(0, 100),
      bullets: [figure.caption, `数据/图片来源：${figure.sourceFile}`].map((line) => line.trim()).filter(Boolean).slice(0, 4),
      speakerNotes: '结合图表说明图中已有的结果与来源。',
      figureId: figure.id,
      layout: 'visual' as const,
    })),
    ...tables.filter((table) => !usedTables.has(table.id)).map((table) => ({
      id: `slide-tbl-${table.id}`,
      title: `${table.number} · ${table.title}`.slice(0, 100),
      bullets: [
        `包含 ${table.headers.length} 列 × ${table.rows.length} 行真实数据`,
        table.note,
      ].map((line) => line.trim()).filter(Boolean).slice(0, 4),
      speakerNotes: '按表中已有数据说明，不补充表外数值。',
      tableId: table.id,
      layout: 'visual' as const,
    })),
  ];
  if (!extras.length) return [...slides];
  const last = slides[slides.length - 1];
  if (last && (last.layout === 'summary' || last.layout === 'takeaway')) {
    return [...slides.slice(0, -1), ...extras, last];
  }
  return [...slides, ...extras];
}
