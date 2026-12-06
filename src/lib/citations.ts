import { normalizeDoi } from './ids';

export interface CitationCheck {
  text: string;
  invalidNumbers: number[];
  unknownDois: string[];
  unsupportedClaims?: string[];
}

export interface OutlineSection {
  heading: string;
  bullets: string[];
}

export interface LiteratureOutline {
  title: string;
  sections: OutlineSection[];
  invalidNumbers: number[];
  unknownDois: string[];
  usedFallbackText: boolean;
  unsupportedBulletCount?: number;
}

const NUMBER_GROUP = /\[\s*(\d+(?:\s*[,，、;；–—~～-]\s*\d+)*)\s*\](?:\([^\n)]*\))?/g;
const VALID_BRACKET = /\[(\d+)\]/g;

export function hasValidCitation(text: string, maxCount: number): boolean {
  if (maxCount <= 0) return false;
  for (const match of text.matchAll(VALID_BRACKET)) {
    const num = Number(match[1]);
    if (Number.isSafeInteger(num) && num >= 1 && num <= maxCount) return true;
  }
  return false;
}

/**
 * PaperQA / OpenScholar-style claim-level evidence gate:
 * returns substantive paragraphs that have zero valid [n] citations pointing to the verified paper pool.
 */
export function findUnsupportedParagraphs(markdown: string, maxCount: number): string[] {
  const unsupported: string[] = [];
  for (const block of markdown.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (/^#{1,6}\s+/.test(trimmed)) continue;
    const body = trimmed.replace(/^[-*]\s+/, '').trim();
    if (body.length < 16) continue;
    if (!hasValidCitation(body, maxCount)) {
      unsupported.push(body.length > 140 ? `${body.slice(0, 140)}…` : body);
    }
  }
  return unsupported;
}

export function sanitizeCitations(
  text: string,
  count: number,
  knownDois: readonly string[],
): CitationCheck {
  const invalid = new Set<number>();
  const normalized = text.replace(/【([\d\s,，、;；–—~～-]+)】|［([\d\s,，、;；–—~～-]+)］/g,
    (_, a: string | undefined, b: string | undefined) => `[${a ?? b}]`);
  const replaced = normalized.replace(NUMBER_GROUP, (_, raw: string) => {
    const valid = new Set<number>();
    const add = (num: number) => {
      if (Number.isSafeInteger(num) && num >= 1 && num <= count) valid.add(num);
      else invalid.add(num);
    };
    for (const part of raw.split(/[,，、;；]/)) {
      const ends = part.split(/[–—~～-]/).map(Number);
      const start = ends[0] ?? 0;
      const end = ends[1];
      if (end === undefined || end < start || end - start > 100) {
        for (const num of ends) add(num);
      } else {
        for (let offset = 0; offset <= end - start; offset += 1) add(start + offset);
      }
    }
    return [...valid].map((num) => `[${num}]`).join('');
  });
  const cleaned = replaced.replace(/[^\S\n]+([，。,.])/g, '$1').trim();

  const known = new Set(
    knownDois.map((doi) => normalizeDoi(doi)).filter((doi): doi is string => Boolean(doi)),
  );
  const unknownDois: string[] = [];
  for (const match of cleaned.matchAll(/\b(10\.\d{4,9}\/[^\s\])>,;，。]+)/gi)) {
    const found = normalizeDoi(match[1] ?? '');
    if (found && !known.has(found) && !unknownDois.includes(found)) unknownDois.push(found);
  }
  return {
    text: cleaned,
    invalidNumbers: [...invalid].sort((left, right) => left - right),
    unknownDois,
  };
}

function asBullets(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function buildOutline(raw: unknown, paperCount: number, knownDois: readonly string[]): LiteratureOutline {
  const invalid = new Set<number>();
  const unknown = new Set<string>();
  const clean = (text: string) => {
    const result = sanitizeCitations(text, paperCount, knownDois);
    for (const num of result.invalidNumbers) invalid.add(num);
    for (const doi of result.unknownDois) unknown.add(doi);
    return result.text;
  };
  const finish = (
    title: string,
    sections: OutlineSection[],
    usedFallbackText: boolean,
  ): LiteratureOutline => {
    let unsupportedBulletCount = 0;
    for (const section of sections) {
      for (const bullet of section.bullets) {
        if (!hasValidCitation(bullet, paperCount)) unsupportedBulletCount += 1;
      }
    }
    return {
      title,
      sections,
      invalidNumbers: [...invalid].sort((left, right) => left - right),
      unknownDois: [...unknown],
      usedFallbackText,
      unsupportedBulletCount,
    };
  };

  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const sectionsRaw = record && Array.isArray(record.sections) ? record.sections : null;
  if (!record || !sectionsRaw) {
    const source = typeof raw === 'string' ? raw : JSON.stringify(raw ?? '');
    return finish(
      '文献综述提纲',
      [{ heading: '模型原文（已去掉无法对应的引用编号）', bullets: [clean(source).slice(0, 4000)] }],
      true,
    );
  }

  const title = clean(typeof record.title === 'string' ? record.title : '文献综述提纲').slice(0, 120) || '文献综述提纲';
  const sections: OutlineSection[] = [];
  for (const section of sectionsRaw.slice(0, 12)) {
    if (!section || typeof section !== 'object') continue;
    const item = section as Record<string, unknown>;
    const heading = clean(typeof item.heading === 'string' ? item.heading : '未命名小节').slice(0, 120);
    const bullets = asBullets(item.bullets ?? item.points ?? item.paragraphs)
      .slice(0, 8)
      .map((bullet) => clean(bullet).slice(0, 2000))
      .filter(Boolean);
    if (!heading && bullets.length === 0) continue;
    sections.push({ heading: heading || '未命名小节', bullets });
  }
  if (sections.length === 0) {
    return finish(
      title,
      [{ heading: '模型原文（已去掉无法对应的引用编号）', bullets: [clean(JSON.stringify(raw)).slice(0, 4000)] }],
      true,
    );
  }
  return finish(title, sections, false);
}

export function outlineToPlainText(outline: LiteratureOutline, references: string): string {
  const lines = [outline.title, ''];
  for (const section of outline.sections) {
    lines.push(section.heading);
    for (const bullet of section.bullets) lines.push(`- ${bullet}`);
    lines.push('');
  }
  lines.push('参考文献');
  lines.push(references);
  return lines.join('\n').trim();
}
