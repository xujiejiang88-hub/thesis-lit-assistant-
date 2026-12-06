import { formatBibTeXList } from './bibtex';
import { formatGbtList } from './gbt7714';
import { projectReferences, screenedPapers, type Project } from './pipelineModel';
import { exportReadingList } from './readingList';
import { resultsMarkdown } from './resultsModel';
import { verifyReview } from './review';
import { formatRis } from './ris';

export function reviewMarkdown(project: Project): string {
  const verified = verifyReview(project.review?.text ?? '', screenedPapers(project));
  return `${verified.text}\n\n## 参考文献\n\n${formatGbtList(projectReferences(project)).replace(/\n/g, '\n\n')}\n`;
}

export function discussionMarkdown(project: Project): string {
  if (!project.results) return '';
  const references = projectReferences(project);
  return `${resultsMarkdown(project.results, references)}\n\n## 参考文献\n\n${formatGbtList(references).replace(/\n/g, '\n\n')}\n`;
}

export async function markdownDocx(markdown: string): Promise<Blob> {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import('docx');
  const headings = [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5];
  const children = markdown.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading?.[1] && heading[2]) {
      return new Paragraph({ text: heading[2], heading: headings[heading[1].length - 1] });
    }
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    return new Paragraph({
      children: (bullet?.[1] ?? line).split(/(\*\*[^*]+\*\*|\[\d+\](?=\S|\s|$))/).filter(Boolean)
        .map((text) => new TextRun({ text: text.replace(/^\*\*|\*\*$/g, ''), bold: text.startsWith('**'), superScript: /^\[\d+\]$/.test(text) && !/^\[\d+\] /.test(line) })),
      ...(bullet ? { bullet: { level: 0 } } : {}),
      spacing: { after: 140, line: 360 },
    });
  });
  return Packer.toBlob(new Document({
    styles: { default: { document: { run: { font: { ascii: 'Times New Roman', eastAsia: '宋体' }, size: 24 } } } },
    sections: [{ children }],
  }));
}

export function projectTextFiles(project: Project) {
  const papers = projectReferences(project);
  const files: Record<string, string> = {
    'references-gbt7714.txt': formatGbtList(papers),
    'references.bib': formatBibTeXList(papers),
    'references.ris': formatRis(papers),
    'reading-list.json': exportReadingList(papers.map((paper) => ({
      id: paper.id, paper, summary: project.summaries[paper.id] ?? null,
      notes: '', tags: [], addedAt: project.updatedAt,
    }))),
  };
  if (project.review?.text.trim()) files['review.md'] = reviewMarkdown(project);
  if (project.results) files['results-discussion.md'] = discussionMarkdown(project);
  const paperNotes = Object.entries(project.deepNotes ?? {});
  const sectionNotes = Object.entries(project.sectionNotes ?? {});
  if (paperNotes.length || sectionNotes.length) {
    const paperMap = new Map(project.papers.map((p) => [p.id, p]));
    const lines: string[] = [`# 深度精读笔记 · ${project.topic}`];
    if (paperNotes.length) {
      lines.push('\n## 单篇精读笔记');
      for (const [paperId, note] of paperNotes) {
        const paper = paperMap.get(paperId);
        lines.push(
          `\n### ${paper?.title ?? paperId}`,
          `- 研究问题：${note.question}`,
          `- 研究方法：${note.method}`,
          `- 主要发现：${note.findings}`,
          `- 局限性：${note.limitations}`,
          `- 与课题关联：${note.relevance}`,
          ...(note.caveat ? [`- 说明：${note.caveat}`] : []),
        );
      }
    }
    if (sectionNotes.length) {
      lines.push('\n## 分节深度笔记');
      for (const [heading, note] of sectionNotes) {
        lines.push(
          `\n### ${heading}`,
          `- 核心问题：${note.question}`,
          `- 方法对比：${note.method}`,
          `- 共识与分歧：${note.findings}`,
          `- 局限与缺口：${note.limitations}`,
          `- 课题切入价值：${note.relevance}`,
          ...(note.caveat ? [`- 说明：${note.caveat}`] : []),
        );
      }
    }
    files['deep-notes.md'] = `${lines.join('\n')}\n`;
  }
  return files;
}

export async function projectZip(project: Project): Promise<Blob> {
  const { strToU8, zip } = await import('fflate');
  const textFiles = projectTextFiles(project);
  const contents = Object.fromEntries(Object.entries(textFiles).map(([name, body]) => [name, strToU8(body)]));
  for (const name of ['review', 'results-discussion']) {
    const markdown = textFiles[`${name}.md`];
    if (markdown) contents[`${name}.docx`] = new Uint8Array(await (await markdownDocx(markdown)).arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    zip(contents, { level: 6 }, (error, data) => {
      if (error) reject(error);
      else resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
    });
  });
}
