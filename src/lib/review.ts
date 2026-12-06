import type { Paper } from '../types';
import { findUnsupportedParagraphs, sanitizeCitations, type CitationCheck } from './citations';
import { clip, objectOf, stringList } from './llmJson';

export const UNSUPPORTED_CLAIM_TAG = '无文献支撑';

export function verifyReview(markdown: string, papers: readonly Paper[]): CitationCheck {
  // PaperQA / OpenScholar-inspired hard gate:
  // 1) Strip any model-invented bibliography section (always replaced by real record-backed list at export).
  // 2) Strip out-of-range citation numbers and unknown DOIs so no invented papers survive.
  // 3) Audit every substantive paragraph for at least one valid citation, flagging uncited claims as unsupported.
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const stripped: string[] = [];
  let bibliographyDepth: number | null = null;
  for (const line of lines) {
    const heading = line.match(/^\s*(#{1,6})\s+(.+)$/);
    const depth = heading?.[1]?.length;
    const label = (heading?.[2] ?? line).trim().replace(/^\*\*|\*\*$/g, '').trim();
    if (/^(?:(?:\d+|[一二三四五六七八九十]+)[.、]\s*)?(?:参考文献|参考书目|bibliography|references)\s*[:：]?$/i.test(label)) {
      bibliographyDepth = depth ?? 6;
      continue;
    }
    if (depth && bibliographyDepth !== null && depth <= bibliographyDepth) bibliographyDepth = null;
    if (bibliographyDepth === null && !/^\s*\[\d+\]:/.test(line)) stripped.push(line);
  }
  const result = sanitizeCitations(stripped.join('\n'), papers.length, papers.flatMap((paper) => paper.doi ? [paper.doi] : []));
  const unknown = new Set(result.unknownDois);
  const cleanedText = result.text.replace(/(?:https?:\/\/(?:dx\.)?doi\.org\/|\bDOI\s*[:：]\s*)?(10\.\d{4,9}\/[^\s\])>,;，。]+)/gi,
    (full, doi: string) => unknown.has(doi.toLowerCase().replace(/[.,;]+$/, '')) ? '' : full);
  return {
    ...result,
    text: cleanedText,
    unsupportedClaims: findUnsupportedParagraphs(cleanedText, papers.length),
  };
}

export function reviewFromJson(data: Record<string, unknown>, papers: readonly Paper[]): CitationCheck {
  const title = clip(data.title, 150).replace(/\s+/g, ' ') || '文献综述';
  const sections = Array.isArray(data.sections) ? data.sections.map(objectOf).slice(0, 12) : [];
  const markdown = [`# ${title}`];
  for (const section of sections) {
    const heading = clip(section.heading, 120).replace(/\s+/g, ' ');
    const paragraphs = stringList(section.paragraphs, 10, 3500);
    if (heading && paragraphs.length) markdown.push(`## ${heading}`, ...paragraphs);
  }
  const review = verifyReview(markdown.join('\n\n'), papers);
  if (!review.text.includes('\n## ') || !/\[\d+\]/.test(review.text)) {
    throw new Error('模型没有生成含有效引文的综述小节。请重试，或调整纳入文献。');
  }
  return review;
}

export interface ReviewSection {
  heading: string;
  body: string;
}

export interface ParsedReview {
  title: string;
  preamble: string;
  sections: ReviewSection[];
}

export function parseReviewSections(markdown: string): ParsedReview {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  const preambleLines: string[] = [];
  const sections: ReviewSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;

  for (const line of lines) {
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && !title && !current && sections.length === 0) {
      title = h1[1]!.trim();
      continue;
    }
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      if (current) {
        sections.push({ heading: current.heading, body: current.lines.join('\n').trim() });
      }
      current = { heading: h2[1]!.trim(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
    else preambleLines.push(line);
  }
  if (current) {
    sections.push({ heading: current.heading, body: current.lines.join('\n').trim() });
  }
  return {
    title: title || '文献综述',
    preamble: preambleLines.join('\n').trim(),
    sections,
  };
}

export function serializeReviewSections(parsed: ParsedReview): string {
  const chunks: string[] = [`# ${parsed.title.trim() || '文献综述'}`];
  if (parsed.preamble.trim()) chunks.push(parsed.preamble.trim());
  for (const section of parsed.sections) {
    const heading = section.heading.trim();
    if (!heading) continue;
    const body = section.body.trim();
    chunks.push(body ? `## ${heading}\n\n${body}` : `## ${heading}`);
  }
  return chunks.join('\n\n');
}

export function replaceReviewSection(
  markdown: string,
  sectionIndex: number,
  nextHeading: string,
  nextBody: string,
): string {
  const parsed = parseReviewSections(markdown);
  if (sectionIndex < 0 || sectionIndex >= parsed.sections.length) return markdown;
  const sections = parsed.sections.map((section, idx) =>
    idx === sectionIndex ? { heading: nextHeading.trim() || section.heading, body: nextBody.trim() } : section,
  );
  return serializeReviewSections({ ...parsed, sections });
}
