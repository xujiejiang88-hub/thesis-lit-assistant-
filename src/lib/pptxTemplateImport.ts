import { SLIDE_TEMPLATES, type UploadedSlideTemplate } from './slideTemplates';

const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PRESENTATION_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_STYLE_XML_BYTES = 2 * 1024 * 1024;

function xmlElement(parent: Document | Element | null, ns: string, name: string): Element | null {
  return parent?.getElementsByTagNameNS(ns, name).item(0) ?? null;
}

function xmlColor(element: Element | null): string | undefined {
  const color = element?.firstElementChild;
  const raw = color?.localName === 'srgbClr' ? color.getAttribute('val') : color?.getAttribute('lastClr');
  return raw && /^[\da-f]{6}$/i.test(raw) ? raw.toUpperCase() : undefined;
}

function themeFont(scheme: Element | null, name: string, fallback: string): string {
  const fonts = xmlElement(scheme, DRAWING_NS, name);
  const hans = [...(fonts?.children ?? [])].find((font) => font.getAttribute('script') === 'Hans');
  const values = [hans, xmlElement(fonts, DRAWING_NS, 'ea'), xmlElement(fonts, DRAWING_NS, 'latin')];
  return values.map((font) => font?.getAttribute('typeface')?.trim())
    .find((face) => face && /^[\p{L}\p{N} ._+-]{1,64}$/u.test(face)) ?? fallback;
}

function luminance(hex: string): number {
  const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(background: string, ink: string): number {
  const bg = luminance(background);
  const fg = luminance(ink);
  return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
}

function mix(background: string, foreground: string, weight: number): string {
  return [0, 2, 4].map((offset) => {
    const base = Number.parseInt(background.slice(offset, offset + 2), 16);
    const target = Number.parseInt(foreground.slice(offset, offset + 2), 16);
    return Math.round(base + (target - base) * weight).toString(16).padStart(2, '0');
  }).join('').toUpperCase();
}

/** Extract only theme and layout metadata. Template text, media and relationships are never read. */
export async function importPptxTemplate(file: File): Promise<UploadedSlideTemplate> {
  if (!/\.(pptx|potx)$/i.test(file.name)) throw new Error('请上传 .pptx 或 .potx 文件。旧版 .ppt 请先另存为 .pptx。');
  if (file.size > MAX_FILE_BYTES) throw new Error('模板文件请控制在 25 MB 以内。');

  const { unzipSync, strFromU8 } = await import('fflate');
  let selectedBytes = 0;
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter(entry) {
    if (!/^ppt\/(?:theme\/theme\d+|slideMasters\/slideMaster1|slideLayouts\/slideLayout\d+)\.xml$/.test(entry.name)) return false;
    selectedBytes += entry.originalSize;
    if (selectedBytes > MAX_STYLE_XML_BYTES) throw new Error('模板的主题与版式数据过大。');
    return true;
  } });
  const themePath = Object.keys(entries).sort().find((path) => /^ppt\/theme\/theme\d+\.xml$/.test(path));
  if (!themePath) throw new Error('这个文件没有可识别的 PowerPoint 主题。');
  const readXml = (filePath: string) => {
    const entry = entries[filePath];
    return entry ? new DOMParser().parseFromString(strFromU8(entry), 'application/xml') : null;
  };
  const template = readXml(themePath);
  const colors = xmlElement(template, DRAWING_NS, 'clrScheme');
  if (!colors) throw new Error('这个文件的 PowerPoint 配色无法读取。');
  const color = (name: string) => xmlColor(xmlElement(colors, DRAWING_NS, name));
  const original = SLIDE_TEMPLATES.clean;
  const master = readXml('ppt/slideMasters/slideMaster1.xml');
  const mapping = xmlElement(master, PRESENTATION_NS, 'clrMap');
  const backgroundFill = xmlElement(xmlElement(master, PRESENTATION_NS, 'bg'), DRAWING_NS, 'solidFill');
  const backgroundRef = backgroundFill?.firstElementChild?.getAttribute('val');
  const background = xmlColor(backgroundFill) ??
    (backgroundRef ? color(mapping?.getAttribute(backgroundRef) ?? backgroundRef) : undefined) ??
    color(mapping?.getAttribute('bg1') ?? 'lt1') ?? original.palette.background;
  const preferredInk = color(mapping?.getAttribute('tx1') ?? 'dk1') ?? original.palette.ink;
  const ink = contrast(background, preferredInk) >= 4.5 ? preferredInk
    : contrast(background, '0B1220') >= 4.5 ? '0B1220' : 'FFFFFF';
  const accent = color('accent1') ?? original.palette.accent;
  const fonts = xmlElement(template, DRAWING_NS, 'fontScheme');
  const layouts = new Set(Object.keys(entries).filter((path) => path.startsWith('ppt/slideLayouts/'))
    .map((path) => readXml(path)?.documentElement.getAttribute('type')));
  const details = [
    '采用上传模板的主题配色、字体和正文背景，保留清晰的标题与正文层次。',
    layouts.has('twoObj') || layouts.has('twoTxTwoObj') || layouts.has('comparison') ? '模板支持双栏比较，适合并列比较方法或结果。' : '',
    layouts.has('picTx') || layouts.has('objTx') ? '模板有图文并排布局，适合一图加一条结论。' : '',
  ];
  return {
    kind: 'uploaded',
    fileName: file.name.slice(0, 160),
    titleFont: themeFont(fonts, 'majorFont', original.titleFont),
    bodyFont: themeFont(fonts, 'minorFont', original.bodyFont),
    styleBrief: details.filter(Boolean).join(''),
    palette: {
      background, ink, accent, muted: mix(background, ink, 0.8), surface: mix(background, ink, 0.08),
      coverBackground: accent, coverInk: contrast(accent, 'FFFFFF') >= 4.5 ? 'FFFFFF' : '0B1220',
    },
  };
}
