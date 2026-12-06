import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { listProjects, putProject } from './projectDb';
import { invalidateStages, newProject, screenedPapers } from './pipelineModel';
import { parseTaggedReferences } from './referenceImport';

it('stores a recoverable project snapshot and rejects concurrent stale writes', async () => {
  const project = newProject('测试课题', 'step', { includeImports: true, useS2: false, imports: [] });
  const first = await putProject(project);
  const resumed = await putProject({
    ...first, status: 'running', stage: 2, queries: ['phase equilibrium'], searchedQueries: ['phase equilibrium'],
  });
  expect(await listProjects()).toContainEqual(resumed);
  await expect(putProject({ ...first, topic: '一个过期修改' })).rejects.toThrow('其他标签页');
  expect(await listProjects()).toContainEqual(resumed);
});

it('keeps stable screened records and invalidates dependent outputs after selection changes', () => {
  const papers = parseTaggedReferences('TY  - JOUR\nTI  - A\nER  -\nTY  - JOUR\nTI  - B\nER  -').papers;
  const project = newProject('测试课题', 'auto', { includeImports: true, useS2: false, imports: papers });
  project.papers = papers;
  project.screening = [...papers].reverse().map((paper) => ({ paperId: paper.id, selected: true, score: 80, reason: '相关' }));
  project.stage = 7;
  project.review = { text: '段落 [1]', invalidNumbers: [], unknownDois: [] };
  expect(screenedPapers(project).map((paper) => paper.title)).toEqual(['B', 'A']);
  const reset = invalidateStages(project, 3);
  expect(reset.stage).toBe(3);
  expect(reset.screening).toBe(project.screening);
  expect(reset.review).toBeNull();
  expect(invalidateStages(project, 1).imports).toBe(project.imports);
});
