import { unzipSync, strFromU8 } from 'fflate';
import { expect, it } from 'vitest';
import { projectZip } from './projectExport';
import { newProject } from './pipelineModel';
import { parseTaggedReferences } from './referenceImport';

it('packages Markdown, valid Word OOXML and record-backed references', async () => {
  const papers = parseTaggedReferences('TY  - JOUR\nTI  - 中文实证研究\nDO  - 10.1000/example\nER  -').papers;
  const project = newProject('相平衡', 'auto', { includeImports: true, useS2: false, imports: papers });
  project.papers = papers;
  project.screening = papers.map((paper) => ({ paperId: paper.id, selected: true, score: 80, reason: '题录相关' }));
  project.review = { text: '# 综述\n\n## 进展\n\n证据 [1] 与未知编号 [999]。', invalidNumbers: [], unknownDois: [] };
  const zip = unzipSync(new Uint8Array(await (await projectZip(project)).arrayBuffer()));
  expect(Object.keys(zip).sort()).toEqual([
    'reading-list.json', 'references-gbt7714.txt', 'references.bib', 'references.ris', 'review.docx', 'review.md',
  ]);
  const content = (file: string) => strFromU8(zip[file] ?? new Uint8Array());
  expect(content('review.md')).toContain('## 参考文献');
  expect(content('review.md')).not.toContain('[999]');
  expect(content('reading-list.json')).toContain('中文实证研究');
  expect(content('references.ris')).toContain('10.1000/example');
  const docx = unzipSync(zip['review.docx'] ?? new Uint8Array());
  const xml = strFromU8(docx['word/document.xml'] ?? new Uint8Array());
  expect(xml).toContain('w:pStyle w:val="Heading1"');
  expect(xml).toContain('中文实证研究');
});
