import type { Project } from './pipelineModel';

const STORE = 'projects';
let database: Promise<IDBDatabase> | undefined;

function openDb(): Promise<IDBDatabase> {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('thesis-lit-projects', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    database = undefined;
    throw error;
  });
  return database;
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as Project[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    request.onerror = () => reject(request.error);
  });
}

export async function putProject(project: Project): Promise<Project> {
  const db = await openDb();
  const next = { ...project, revision: project.revision + 1, updatedAt: new Date().toISOString() };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.get(project.id);
    let conflict = false;
    request.onsuccess = () => {
      const previous = request.result as Project | undefined;
      if ((previous?.revision ?? 0) !== project.revision) {
        conflict = true;
        tx.abort();
      } else {
        store.put(next);
      }
    };
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(new Error(conflict
      ? '此项目已在其他标签页更新。请刷新后继续。'
      : '项目无法保存，请检查浏览器存储权限或可用空间。', { cause: tx.error }));
  });
}
