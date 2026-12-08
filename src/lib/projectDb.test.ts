import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { closeProjectDbForTests, getUploadedPdf, listProjects, putProject, putUploadedPdf } from './projectDb';
import { invalidateStages, newProject, screenedPapers } from './pipelineModel';
import { parseTaggedReferences } from './referenceImport';

it('upgrades a version-1 database and keeps uploaded PDF bytes out of the project record', async () => {
  await closeProjectDbForTests();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('thesis-lit-projects');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('delete blocked'));
  });
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('thesis-lit-projects', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({
        id: 'legacy-project',
        revision: 1,
        updatedAt: '2020-01-01T00:00:00.000Z',
        topic: '旧项目',
      });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
  const listed = await listProjects();
  expect(listed.some((project) => project.id === 'legacy-project' && project.topic === '旧项目')).toBe(true);
  const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  await putUploadedPdf('legacy-project', 'paper-1', bytes);
  expect(Array.from(await getUploadedPdf('legacy-project', 'paper-1') ?? [])).toEqual(Array.from(bytes));
  const again = (await listProjects()).find((project) => project.id === 'legacy-project');
  expect(again).not.toHaveProperty('pdfBytes');
  expect(JSON.stringify(again)).not.toContain('255,80,68,70');
});

it('keeps uploaded figures on the project across a simulated reload', async () => {
  const project = newProject('图持久化', 'step', { includeImports: true, useS2: false, imports: [] });
  const figure = { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', caption: 'reload-plot.png' };
  const saved = await putProject({ ...project, figureUploads: { 'paper-1': [figure] } });
  const reloaded = (await listProjects()).find((item) => item.id === saved.id);
  expect(reloaded?.figureUploads?.['paper-1']).toEqual([figure]);
});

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
