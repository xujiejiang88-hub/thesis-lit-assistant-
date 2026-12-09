export interface SlidePalette {
  background: string;
  ink: string;
  muted: string;
  surface: string;
  accent: string;
  coverBackground: string;
  coverInk: string;
}

interface TemplateStyle {
  palette: SlidePalette;
  titleFont: string;
  bodyFont: string;
  styleBrief: string;
}

interface PresetTemplate extends TemplateStyle {
  name: string;
  sourceUrl: string;
}

const DEFAULT_FONT = 'Microsoft YaHei';

export const SLIDE_TEMPLATES = {
  clean: {
    name: 'Quarto Clean',
    sourceUrl: 'https://grantmcdermott.com/quarto-revealjs-clean/demo.html',
    styleBrief: '极简浅色演示，左对齐大标题、宽留白与细分隔线。用一张图或一个主结论统领每页。',
    titleFont: DEFAULT_FONT,
    bodyFont: DEFAULT_FONT,
    palette: {
      background: 'FFFFFF', ink: '20282B', muted: '4D6665', surface: 'EBF3EF',
      accent: '166D60', coverBackground: 'EAF4F0', coverInk: '18302D',
    },
  },
  university: {
    name: 'Touying University',
    sourceUrl: 'https://github.com/touying-typ/touying/blob/main/examples/university.typ',
    styleBrief: '学院汇报风格，深蓝封面、统一页眉和浅色正文。用双栏比较研究路线，用重点页强调已有证据支持的结论。',
    titleFont: DEFAULT_FONT,
    bodyFont: DEFAULT_FONT,
    palette: {
      background: 'FAFBFE', ink: '142441', muted: '53627B', surface: 'E9F0FC',
      accent: '3561AC', coverBackground: '172E58', coverInk: 'FFFFFF',
    },
  },
  midnight: {
    name: 'SeaSlides Midnight',
    sourceUrl: 'https://github.com/touying-typ/seaslides#theme-gallery',
    styleBrief: '深色高对比演示，使用浅字和一种强调色。用简洁的重点页突出关键发现，图表保留清晰底板。',
    titleFont: DEFAULT_FONT,
    bodyFont: DEFAULT_FONT,
    palette: {
      background: '172033', ink: 'EFF5FF', muted: 'BCCCE4', surface: '23304A',
      accent: '84CBFF', coverBackground: '101828', coverInk: 'F5F8FF',
    },
  },
} as const satisfies Record<string, PresetTemplate>;

export type SlideTemplateId = keyof typeof SLIDE_TEMPLATES;

export interface UploadedSlideTemplate extends TemplateStyle {
  kind: 'uploaded';
  fileName: string;
}

export type SlideTemplateSelection = { kind: 'preset'; id: SlideTemplateId } | UploadedSlideTemplate;

export function getSlideTemplate(selection?: SlideTemplateSelection) {
  if (selection?.kind === 'uploaded') {
    const { palette, titleFont, bodyFont, styleBrief } = selection;
    return { name: '用户上传的 PowerPoint 模板', palette, titleFont, bodyFont, styleBrief };
  }
  return SLIDE_TEMPLATES[selection?.id ?? 'clean'] ?? SLIDE_TEMPLATES.clean;
}
