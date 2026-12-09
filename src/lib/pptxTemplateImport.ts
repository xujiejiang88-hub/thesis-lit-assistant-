import { SLIDE_TEMPLATES, type UploadedSlideTemplate } from './slideTemplates';

const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PRESENTATION_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_STYLE_XML_BYTES = 2 * 1024 * 1024;

function xmlElement(parent: Document | Element | null, ns: string, name: string): Element | null {
  return parent?.getElementsByTagNameNS(ns, name).item(0) ?? null;
}

interface DrawingModifier {
  kind: string;
  amount: number;
}

function normalizeHex(value: string | null): string | undefined {
  const hex = value?.replace(/^#/, '') ?? '';
  return /^[\da-f]{6}$/i.test(hex) ? hex.toUpperCase() : undefined;
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function rgbChannels(hex: string): [number, number, number] {
  return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number];
}

function hexFromRgb(channels: [number, number, number]): string {
  return channels.map((channel) => clampByte(channel).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue = (max === red ? (green - blue) / delta + (green < blue ? 6 : 0)
    : max === green ? (blue - red) / delta + 2
      : (red - green) / delta + 4) / 6;
  return [hue, saturation, lightness];
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  if (saturation === 0) {
    const gray = lightness * 255;
    return [gray, gray, gray];
  }
  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  const channel = (offset: number) => {
    let t = offset;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255];
}

/** Apply DrawingML color modifiers (lumMod, lumOff, shade, tint, satMod) in document order. */
export function modulateDrawingColor(hex: string, modifiers: readonly DrawingModifier[]): string {
  let [red, green, blue] = rgbChannels(hex);
  for (const modifier of modifiers) {
    const scale = modifier.amount / 100000;
    if (!Number.isFinite(scale)) continue;
    if (modifier.kind === 'shade') {
      red *= scale;
      green *= scale;
      blue *= scale;
    } else if (modifier.kind === 'tint') {
      red = red * scale + 255 * (1 - scale);
      green = green * scale + 255 * (1 - scale);
      blue = blue * scale + 255 * (1 - scale);
    } else if (modifier.kind === 'lumMod' || modifier.kind === 'lumOff' || modifier.kind === 'satMod') {
      const [hue, initialSaturation, initialLightness] = rgbToHsl(red, green, blue);
      let saturation = initialSaturation;
      let lightness = initialLightness;
      if (modifier.kind === 'lumMod') lightness *= scale;
      else if (modifier.kind === 'lumOff') lightness += scale;
      else saturation *= scale;
      lightness = Math.min(1, Math.max(0, lightness));
      saturation = Math.min(1, Math.max(0, saturation));
      [red, green, blue] = hslToRgb(hue, saturation, lightness);
    }
  }
  return hexFromRgb([red, green, blue]);
}

function modifiersOf(node: Element): DrawingModifier[] {
  return [...node.children].flatMap((child) => {
    const amount = Number(child.getAttribute('val'));
    return Number.isFinite(amount) ? [{ kind: child.localName ?? '', amount }] : [];
  });
}

function resolveThemeColor(
  node: Element | null,
  scheme: Element,
  mapping: Element | null,
  seen = new Set<string>(),
): string | undefined {
  if (!node) return undefined;
  if (node.localName === 'srgbClr' || node.localName === 'sysClr') {
    const base = normalizeHex(node.localName === 'srgbClr' ? node.getAttribute('val') : node.getAttribute('lastClr'));
    return base ? modulateDrawingColor(base, modifiersOf(node)) : undefined;
  }
  if (node.localName !== 'schemeClr') return undefined;
  const ref = node.getAttribute('val')?.trim() ?? '';
  if (!ref || seen.has(ref)) return undefined;
  const target = mapping?.getAttribute(ref) || ref;
  if (seen.has(target)) return undefined;
  const nextSeen = new Set(seen);
  nextSeen.add(ref);
  nextSeen.add(target);
  const base = resolveThemeColor(xmlElement(scheme, DRAWING_NS, target)?.firstElementChild ?? null, scheme, mapping, nextSeen);
  return base ? modulateDrawingColor(base, modifiersOf(node)) : undefined;
}

function namedThemeColor(name: string, scheme: Element, mapping: Element | null): string | undefined {
  const target = mapping?.getAttribute(name) || name;
  return resolveThemeColor(xmlElement(scheme, DRAWING_NS, target)?.firstElementChild ?? null, scheme, mapping);
}

function gradientColor(fill: Element | null, scheme: Element, mapping: Element | null): string | undefined {
  if (!fill) return undefined;
  const stops = [...fill.getElementsByTagNameNS(DRAWING_NS, 'gs')]
    .sort((left, right) => Number(left.getAttribute('pos') ?? 0) - Number(right.getAttribute('pos') ?? 0));
  return resolveThemeColor(stops[0]?.firstElementChild ?? null, scheme, mapping);
}

function readableInk(background: string, preferred: string): string {
  const candidates = [preferred, '0B1220', 'FFFFFF'];
  return candidates.find((color) => contrast(background, color) >= 4.5)
    ?? candidates.reduce((best, color) => (contrast(background, color) > contrast(background, best) ? color : best));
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
  const original = SLIDE_TEMPLATES.clean;
  const master = readXml('ppt/slideMasters/slideMaster1.xml');
  const mapping = xmlElement(master, PRESENTATION_NS, 'clrMap');
  const backgroundNode = xmlElement(master, PRESENTATION_NS, 'bg');
  const solidFill = xmlElement(backgroundNode, DRAWING_NS, 'solidFill');
  const background = resolveThemeColor(solidFill?.firstElementChild ?? null, colors, mapping)
    ?? gradientColor(xmlElement(backgroundNode, DRAWING_NS, 'gradFill'), colors, mapping)
    ?? resolveThemeColor(xmlElement(backgroundNode, PRESENTATION_NS, 'bgRef')?.firstElementChild ?? null, colors, mapping)
    ?? namedThemeColor(mapping?.getAttribute('bg1') ?? 'lt1', colors, mapping)
    ?? original.palette.background;
  const preferredInk = namedThemeColor(mapping?.getAttribute('tx1') ?? 'dk1', colors, mapping) ?? original.palette.ink;
  const ink = readableInk(background, preferredInk);
  const accent = resolveThemeColor(xmlElement(colors, DRAWING_NS, 'accent1')?.firstElementChild ?? null, colors, mapping)
    ?? original.palette.accent;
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
      coverBackground: accent, coverInk: readableInk(accent, 'FFFFFF'),
    },
  };
}
