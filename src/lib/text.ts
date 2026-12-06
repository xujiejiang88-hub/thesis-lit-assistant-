export function hasCjk(value: string): boolean {
  return /[\u3400-\u9fff]/.test(value);
}

export function tightenCjk(value: string): string {
  let current = value.trim();
  let previous = '';
  while (current !== previous) {
    previous = current;
    current = current.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, '$1$2');
  }
  return current;
}

export function plainText(input: string): string {
  const withoutTags = input
    .replace(/<jats:p[^>]*>/gi, '')
    .replace(/<\/jats:p>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  const decoded = withoutTags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => fromCodePoint(Number.parseInt(code, 16)));
  return decoded.replace(/\s+/g, ' ').trim();
}

function fromCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function firstText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const found = value.find((item) => typeof item === 'string');
    return typeof found === 'string' ? found : '';
  }
  return '';
}

export function asText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fence?.[1] ?? trimmed).trim();
  try {
    return JSON.parse(body) as unknown;
  } catch {
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(body.slice(start, end + 1)) as unknown;
    throw new Error('模型没有返回可解析的 JSON');
  }
}

export function splitTags(text: string): string[] {
  const unique: string[] = [];
  for (const part of text.split(/[,，;；]/)) {
    const tag = part.trim().slice(0, 24);
    if (!tag || unique.includes(tag)) continue;
    unique.push(tag);
    if (unique.length >= 12) break;
  }
  return unique;
}
