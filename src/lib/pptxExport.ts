import { renderChartSvg, svgToDataUrl } from './visuals';
import type { WorkflowFigure, WorkflowSlide, WorkflowTable } from './workflowModel';

export interface PptxExportInput {
  title: string;
  topic: string;
  slides: readonly WorkflowSlide[];
  figures: readonly WorkflowFigure[];
  tables: readonly WorkflowTable[];
}

/**
 * Converts an SVG data URL into a PNG data URL in browser environments for reliable
 * PowerPoint image embedding. Returns null in non-DOM test environments.
 */
async function rasterizeSvgDataUrl(svgDataUrl: string, width = 960, height = 508): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = svgDataUrl;
  });
}

async function resolveFigureImageForPptx(figure: WorkflowFigure): Promise<string | null> {
  if (figure.imageDataUrl && /^data:image\/(?:png|jpeg|jpg|gif);base64,/i.test(figure.imageDataUrl)) {
    return figure.imageDataUrl;
  }
  if (figure.kind === 'chart' && figure.data?.length) {
    const svgUrl = svgToDataUrl(renderChartSvg(figure));
    return rasterizeSvgDataUrl(svgUrl);
  }
  return null;
}

/**
 * Lazy-loaded MIT pptxgenjs exporter. Never imported on initial page load.
 */
export async function exportSlidesPptx(input: PptxExportInput): Promise<Blob> {
  const mod = await import('pptxgenjs');
  const PptxGenJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pptx = new (PptxGenJS as any)();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = input.title || input.topic || '毕业论文汇报';
  pptx.subject = input.topic;
  pptx.author = '毕设文献助手 · Thesis Workflow';

  const figMap = new Map(input.figures.map((f) => [f.id, f]));
  const tblMap = new Map(input.tables.map((t) => [t.id, t]));

  const slidesToRender = input.slides.length
    ? input.slides
    : [
        {
          id: 'fallback',
          title: input.title || input.topic || '毕业论文汇报',
          bullets: ['请在阶段 4 编辑或生成汇报幻灯片内容。'],
          speakerNotes: '',
          layout: 'cover' as const,
        },
      ];

  for (const [index, spec] of slidesToRender.entries()) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FCFCFC' };

    // Top subtle accent bar (Grok-Bot palette #1680F3, no logos)
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.1,
      fill: { color: '1680F3' },
      line: { color: '1680F3' },
    });

    if (spec.layout === 'cover' && index === 0) {
      slide.addText(spec.title || input.title, {
        x: 0.9,
        y: 1.5,
        w: 11.5,
        h: 1.5,
        fontSize: 32,
        bold: true,
        color: '1C1C1C',
        fontFace: 'Microsoft YaHei',
      });
      if (spec.bullets.length) {
        slide.addText(
          spec.bullets.map((line) => ({
            text: line,
            options: { bullet: false, breakLine: true, paraSpaceAfter: 10 },
          })),
          {
            x: 0.9,
            y: 3.3,
            w: 11.2,
            h: 2.6,
            fontSize: 16,
            color: '555555',
            fontFace: 'Microsoft YaHei',
          },
        );
      }
    } else {
      slide.addText(spec.title, {
        x: 0.7,
        y: 0.45,
        w: 11.8,
        h: 0.7,
        fontSize: 24,
        bold: true,
        color: '1C1C1C',
        fontFace: 'Microsoft YaHei',
      });
      slide.addShape(pptx.ShapeType.line, {
        x: 0.7,
        y: 1.2,
        w: 11.9,
        h: 0,
        line: { color: 'DCDCDC', width: 1 },
      });

      const figure = spec.figureId ? figMap.get(spec.figureId) : undefined;
      const table = spec.tableId ? tblMap.get(spec.tableId) : undefined;
      const figImage = figure ? await resolveFigureImageForPptx(figure) : null;

      if (figImage && figure) {
        if (spec.bullets.length) {
          slide.addText(
            spec.bullets.map((line) => ({
              text: line,
              options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
            })),
            {
              x: 0.7,
              y: 1.45,
              w: 4.5,
              h: 5.0,
              fontSize: 15,
              color: '2C2C2C',
              fontFace: 'Microsoft YaHei',
              valign: 'top',
            },
          );
        }
        slide.addImage({
          data: figImage,
          x: 5.5,
          y: 1.45,
          w: 7.1,
          h: 4.6,
          sizing: { type: 'contain', w: 7.1, h: 4.6 },
        });
        slide.addText(`${figure.number} ${figure.title}`, {
          x: 5.5,
          y: 6.15,
          w: 7.1,
          h: 0.4,
          fontSize: 11,
          color: '6E6E6E',
          align: 'center',
          fontFace: 'Microsoft YaHei',
        });
      } else if (table) {
        const rows = [
          table.headers.map((h) => ({
            text: h,
            options: { bold: true, fill: { color: 'F5F5F5' }, color: '1C1C1C', fontSize: 12 },
          })),
          ...table.rows.slice(0, 8).map((row) =>
            row.map((cell) => ({
              text: cell,
              options: { color: '2C2C2C', fontSize: 11 },
            })),
          ),
        ];
        slide.addTable(rows, {
          x: 0.7,
          y: 1.45,
          w: 11.9,
          border: { pt: 0.5, color: 'D0D0D0' },
          fontFace: 'Microsoft YaHei',
        });
        if (spec.bullets.length) {
          slide.addText(spec.bullets.join(' · '), {
            x: 0.7,
            y: 6.2,
            w: 11.9,
            h: 0.5,
            fontSize: 12,
            color: '555555',
            fontFace: 'Microsoft YaHei',
          });
        }
      } else {
        slide.addText(
          (spec.bullets.length ? spec.bullets : ['（待补充本页要点）']).map((line) => ({
            text: line,
            options: { bullet: true, breakLine: true, paraSpaceAfter: 12 },
          })),
          {
            x: 0.85,
            y: 1.5,
            w: 11.5,
            h: 5.2,
            fontSize: 17,
            color: '1C1C1C',
            fontFace: 'Microsoft YaHei',
            valign: 'top',
          },
        );
      }
    }

    // Slide number footer
    slide.addText(`${index + 1} / ${slidesToRender.length}`, {
      x: 11.7,
      y: 7.0,
      w: 1.1,
      h: 0.3,
      fontSize: 10,
      color: '888888',
      align: 'right',
      fontFace: 'Microsoft YaHei',
    });

    if (spec.speakerNotes?.trim()) {
      slide.addNotes(spec.speakerNotes.trim());
    }
  }

  const output = await pptx.write({ outputType: 'arraybuffer' });
  const buffer = output instanceof ArrayBuffer ? output : new Uint8Array(output).buffer;
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
}
