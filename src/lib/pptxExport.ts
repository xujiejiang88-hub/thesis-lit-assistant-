import { pptxImageDataUrl } from './figureRaster';
import { getSlideTemplate, type SlideTemplateSelection } from './slideTemplates';
import type { WorkflowFigure, WorkflowSlide, WorkflowTable } from './workflowModel';

export interface PptxExportInput {
  title: string;
  topic: string;
  slides: readonly WorkflowSlide[];
  figures: readonly WorkflowFigure[];
  tables: readonly WorkflowTable[];
  slideTemplate?: SlideTemplateSelection;
}

/** Render the AI's page decisions as editable PowerPoint text, shapes, charts and tables. */
export async function exportSlidesPptx(input: PptxExportInput): Promise<Blob> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  const { palette, titleFont, bodyFont } = getSlideTemplate(input.slideTemplate);
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = input.title || input.topic || '毕业论文汇报';
  pptx.subject = input.topic;
  pptx.author = '毕设文献助手 · Thesis Workflow';
  pptx.theme = { headFontFace: titleFont, bodyFontFace: bodyFont };

  const figMap = new Map(input.figures.map((figure) => [figure.id, figure]));
  const tblMap = new Map(input.tables.map((table) => [table.id, table]));
  const slides: readonly WorkflowSlide[] = input.slides.length ? input.slides : [{
    id: 'fallback', title: pptx.title, bullets: ['请在阶段 4 生成或编辑汇报幻灯片。'], speakerNotes: '', layout: 'cover',
  }];

  for (const [index, spec] of slides.entries()) {
    const slide = pptx.addSlide();
    const isCover = spec.layout === 'cover' && index === 0;
    const addPanel = (x: number, y: number, w: number, h: number, fill: string) =>
      slide.addShape(pptx.ShapeType.rect, {
        x, y, w, h, fill: { color: fill }, line: { transparency: 100 },
      });

    const addList = (lines: string[], x: number, y: number, w: number, h: number, fontSize: number, color = palette.ink) => {
      if (!lines.length) return;
      slide.addText(
        lines.map((line) => ({ text: line, options: { bullet: !isCover, breakLine: true } })),
        { x, y, w, h, fontSize, fontFace: bodyFont, color, paraSpaceAfter: 13, valign: 'top', margin: 0, fit: 'shrink' },
      );
    };

    slide.background = { color: isCover ? palette.coverBackground : palette.background };
    if (isCover) {
      addPanel(0.88, 1.18, 0.7, 0.07, palette.coverInk);
      slide.addText(spec.title || pptx.title, {
        x: 0.88, y: 1.65, w: 11.4, h: 2.1, fontSize: 43, bold: true,
        color: palette.coverInk, fontFace: titleFont, margin: 0, fit: 'shrink',
      });
      addList(spec.bullets, 0.9, 4.1, 10.9, 2.3, 18, palette.coverInk);
    } else {
      addPanel(0.72, 0.53, 0.08, 0.72, palette.accent);
      slide.addText(spec.title, {
        x: 0.95, y: 0.47, w: 11.65, h: 0.86, fontSize: 28,
        bold: true, color: palette.ink, fontFace: titleFont, margin: 0, fit: 'shrink',
      });
      addPanel(0.72, 1.48, 11.89, 0.025, palette.surface);

      const figure = spec.figureId ? figMap.get(spec.figureId) : undefined;
      const table = spec.tableId ? tblMap.get(spec.tableId) : undefined;
      const figureImage = figure?.imageDataUrl ? await pptxImageDataUrl(figure.imageDataUrl) : null;
      const chart = figure?.kind === 'chart' && !figureImage && figure.data?.length ? figure : undefined;

      if (figure && (figureImage || chart)) {
        const hasAnalysis = Boolean(spec.bullets.length);
        const x = hasAnalysis ? 5.1 : 0.82;
        const w = hasAnalysis ? 7.32 : 11.6;
        addList(spec.bullets, 0.82, 1.95, 3.95, 4.65, 17);
        if (figureImage) {
          addPanel(x, 1.8, w, 4.52, 'FFFFFF');
          slide.addImage({ data: figureImage, x, y: 1.8, w, h: 4.52, sizing: { type: 'contain', w, h: 4.52 } });
        } else if (chart?.data) {
          slide.addChart(chart.chartType === 'line' ? pptx.ChartType.line : pptx.ChartType.bar, [{
            name: chart.yLabel || chart.title,
            labels: chart.data.map((point) => point.label),
            values: chart.data.map((point) => point.value),
          }], {
            x, y: 1.8, w, h: 4.52, showLegend: false, chartColors: [palette.accent],
            chartArea: { fill: { color: palette.surface } },
            catAxisLabelFontSize: 11, valAxisLabelFontSize: 11,
            catAxisLabelColor: palette.ink, valAxisLabelColor: palette.ink,
            catAxisLineColor: palette.muted, valAxisLineColor: palette.muted,
            valGridLine: { color: palette.muted, size: 1 },
            ...(chart.chartType === 'bar' ? { barDir: 'col' as const } : {}),
          });
        }
        slide.addText(`${figure.number} ${figure.title} · ${figure.sourceFile}`, {
          x, y: 6.42, w, h: 0.32, fontSize: 11, color: palette.muted, fontFace: bodyFont,
          margin: 0, align: 'center', fit: 'shrink',
        });
      } else if (table) {
        const rows = [
          table.headers.map((header) => ({
            text: header,
            options: { bold: true, fill: { color: palette.surface }, color: palette.ink, fontSize: 12 },
          })),
          ...table.rows.slice(0, 8).map((row) => row.map((cell) => ({
            text: cell, options: { color: palette.ink, fontSize: 11, fill: { color: palette.background } },
          }))),
        ];
        slide.addTable(rows, {
          x: 0.72, y: 1.82, w: 11.89, h: 3.55, border: { pt: 0.5, color: palette.muted },
          fontFace: bodyFont, rowH: 0.38, autoPage: false,
        });
        addList(spec.bullets, 0.82, 5.43, 11.6, 1.07, 13);
        const limit = table.rows.length > 8 ? ` · 显示前 8 / ${table.rows.length} 行` : '';
        slide.addText(`${table.number} ${table.title} · ${table.sourceFile}${limit}`, {
          x: 0.82, y: 6.6, w: 11.6, h: 0.25, color: palette.muted, fontSize: 10, fontFace: bodyFont, fit: 'shrink',
        });
      } else if (spec.layout === 'comparison' && spec.bullets.length >= 2) {
        const midpoint = Math.ceil(spec.bullets.length / 2);
        addPanel(0.72, 1.87, 5.78, 4.8, palette.surface);
        addPanel(6.82, 1.87, 5.78, 4.8, palette.surface);
        addList(spec.bullets.slice(0, midpoint), 1, 2.23, 5.25, 4.08, 20);
        addList(spec.bullets.slice(midpoint), 7.1, 2.23, 5.25, 4.08, 20);
      } else if ((spec.layout === 'takeaway' || spec.layout === 'summary') && spec.bullets[0]) {
        addPanel(0.72, 1.87, 11.88, 1.78, palette.surface);
        slide.addText(spec.bullets[0], {
          x: 1.04, y: 2.07, w: 11.2, h: 1.38, fontSize: 28,
          bold: true, color: palette.ink, fontFace: titleFont, margin: 0, fit: 'shrink',
        });
        addList(spec.bullets.slice(1), 1.04, 4.05, 11.2, 2.58, 19);
      } else {
        addList(spec.bullets.length ? spec.bullets : ['（待补充本页要点）'], 0.91, 1.96, 11.45, 4.88, 21);
      }
    }

    slide.addText(`${index + 1} / ${slides.length}`, {
      x: 11.65, y: 7.02, w: 0.95, h: 0.25, fontSize: 10,
      color: isCover ? palette.coverInk : palette.muted, align: 'right', fontFace: bodyFont, margin: 0,
    });
    if (spec.speakerNotes?.trim()) slide.addNotes(spec.speakerNotes.trim());
  }

  const output = await pptx.write({ outputType: 'arraybuffer', compression: true });
  const buffer = output instanceof ArrayBuffer ? output : new Uint8Array(output as Uint8Array).buffer;
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}
