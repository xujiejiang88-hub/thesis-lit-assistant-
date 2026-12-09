import { renderChartSvg, svgToDataUrl } from './visuals';
import type { WorkflowFigure } from './workflowModel';

export interface EmbeddableFigureImage {
  bytes: Uint8Array;
  type: 'png' | 'jpg' | 'gif';
  width: number;
  height: number;
}

const MAX_DISPLAY_WIDTH = 480;
const MAX_DISPLAY_HEIGHT = 360;

function hasCanvas(): boolean {
  return typeof document !== 'undefined' && typeof Image !== 'undefined';
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'webp' } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match?.[1] || !match[2]) return null;
  const rawType = match[1].toLowerCase();
  const type = rawType === 'jpeg' ? 'jpg' : (rawType as 'png' | 'jpg' | 'gif' | 'webp');
  try {
    const binary = atob(match[2].replace(/\s/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return { bytes, type };
  } catch {
    return null;
  }
}

function readU32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

/** Pixel size from a PNG, JPEG, or GIF header. WebP and unknown files return null. */
export function imagePixelSize(bytes: Uint8Array, type: string): { width: number; height: number } | null {
  if (type === 'png' && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: readU32(bytes, 16), height: readU32(bytes, 20) };
  }
  if (type === 'gif' && bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49) {
    return { width: readU16(bytes, 6), height: readU16(bytes, 8) };
  }
  if (type === 'jpg') {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1]!;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: (bytes[offset + 5]! << 8) | bytes[offset + 6]!, width: (bytes[offset + 7]! << 8) | bytes[offset + 8]! };
      }
      const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
      if (length < 2) break;
      offset += 2 + length;
    }
  }
  return null;
}

export function fitDisplaySize(width: number, height: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: MAX_DISPLAY_WIDTH, height: MAX_DISPLAY_HEIGHT };
  const scale = Math.min(MAX_DISPLAY_WIDTH / width, MAX_DISPLAY_HEIGHT / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!hasCanvas()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function canvasPng(src: string, width: number, height: number): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const image = await loadImage(src);
  if (!image || !hasCanvas()) return null;
  const pixelWidth = image.naturalWidth || width;
  const pixelHeight = image.naturalHeight || height;
  if (!(pixelWidth > 0) || !(pixelHeight > 0)) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, pixelWidth, pixelHeight);
    context.drawImage(image, 0, 0, pixelWidth, pixelHeight);
    return { dataUrl: canvas.toDataURL('image/png'), width: pixelWidth, height: pixelHeight };
  } catch {
    return null;
  }
}

/** Browser-only WebP/SVG to PNG. Returns null where canvas is unavailable, without throwing. */
export async function rasterizeToPng(src: string, width = 0, height = 0): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!hasCanvas()) return null;
  return canvasPng(src, width, height);
}

/** PowerPoint has no standard WebP part. Convert in the browser and keep the original data URL otherwise. */
export async function pptxImageDataUrl(dataUrl: string): Promise<string | null> {
  if (!/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(dataUrl)) return null;
  if (!/^data:image\/webp;base64,/i.test(dataUrl)) return dataUrl;
  const png = await rasterizeToPng(dataUrl);
  return png?.dataUrl ?? dataUrl;
}

/**
 * PNG/JPEG/GIF are embedded directly. WebP and generated chart SVGs are rasterized in the browser.
 * Non-DOM callers receive null for those two cases and keep the caption.
 */
export async function embeddableFigureImage(figure: WorkflowFigure): Promise<EmbeddableFigureImage | null> {
  const uploaded = figure.imageDataUrl ? decodeDataUrl(figure.imageDataUrl) : null;
  if (uploaded && uploaded.type !== 'webp') {
    const size = imagePixelSize(uploaded.bytes, uploaded.type) ?? { width: MAX_DISPLAY_WIDTH, height: MAX_DISPLAY_HEIGHT };
    return { bytes: uploaded.bytes, type: uploaded.type, ...fitDisplaySize(size.width, size.height) };
  }
  const source = uploaded?.type === 'webp'
    ? figure.imageDataUrl!
    : figure.kind === 'chart' && figure.data?.length
      ? svgToDataUrl(renderChartSvg(figure))
      : '';
  if (!source) return null;
  const png = await rasterizeToPng(source);
  if (!png) return null;
  const decoded = decodeDataUrl(png.dataUrl);
  if (!decoded || decoded.type !== 'png') return null;
  return { bytes: decoded.bytes, type: 'png', ...fitDisplaySize(png.width, png.height) };
}
