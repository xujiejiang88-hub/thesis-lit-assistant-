import type { Project } from './pipelineModel';
import { isPdfBytes } from './fullText';

const DB_NAME = 'thesis-lit-projects';
const DB_VERSION = 2;
const STORE = 'projects';
/** User-uploaded PDFs only. Legal OA PDFs are fetched again; nothing downloaded behind a login is stored. */
const PDF_STORE = 'pdfs';
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
let database: Promise<IDBDatabase> | undefined;

interface PdfRecord {
  id: string;
  bytes: ArrayBuffer;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('当前环境没有 IndexedDB。'));
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(PDF_STORE)) db.createObjectStore(PDF_STORE, { keyPath: 'id' });
    };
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

function pdfKey(projectId: string, paperId: string): string {
  return `${projectId}:${paperId}`;
}

/** Closes the cached connection so tests can delete or recreate the database. */
export async function closeProjectDbForTests(): Promise<void> {
  const pending = database;
  database = undefined;
  if (!pending) return;
  try {
    const db = await pending;
    db.close();
  } catch {
    // The open already failed.
  }
}

export async function putUploadedPdf(projectId: string, paperId: string, bytes: Uint8Array): Promise<void> {
  if (!projectId || !paperId) throw new Error('无法保存上传的 PDF。');
  if (!isPdfBytes(bytes)) throw new Error('只能保存用户上传的 PDF。');
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error('PDF 超过 12 MB，请只上传需要的部分。');
  const db = await openDb();
  const record: PdfRecord = { id: pdfKey(projectId, paperId), bytes: bytes.slice().buffer };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readwrite');
    tx.objectStore(PDF_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('上传的 PDF 无法保存，请检查浏览器存储空间。'));
    tx.onerror = () => reject(tx.error ?? new Error('上传的 PDF 无法保存，请检查浏览器存储空间。'));
  });
}

export async function getUploadedPdf(projectId: string, paperId: string): Promise<Uint8Array | null> {
  if (typeof indexedDB === 'undefined' || !projectId || !paperId) return null;
  try {
    const db = await openDb();
    const record = await new Promise<PdfRecord | undefined>((resolve, reject) => {
      const request = db.transaction(PDF_STORE).objectStore(PDF_STORE).get(pdfKey(projectId, paperId));
      request.onsuccess = () => resolve(request.result as PdfRecord | undefined);
      request.onerror = () => reject(request.error);
    });
    if (!record?.bytes) return null;
    const bytes = new Uint8Array(record.bytes);
    return isPdfBytes(bytes) ? bytes : null;
  } catch {
    return null;
  }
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
