import { useEffect, useRef, useState } from 'react';
import { listProjects, putProject } from '../lib/projectDb';
import type { Project } from '../lib/pipelineModel';

type Save = (project: Project) => Promise<Project>;
type Work = (project: Project, signal: AbortSignal, save: Save) => Promise<void>;

const ACTIVE_KEY = 'tla.active-project';

function selectedId() {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function useProjects() {
  const records = useRef(new Map<string, Project>());
  const revisions = useRef(new Map<string, number>());
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const job = useRef<AbortController | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [active, setActive] = useState<string | null>(selectedId);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState('');
  const [workError, setWorkError] = useState('');

  useEffect(() => {
    let disposed = false;
    void listProjects().then((list) => {
      if (disposed) return;
      records.current = new Map(list.map((project) => [project.id, project]));
      revisions.current = new Map(list.map((project) => [project.id, project.revision]));
      setProjects(list);
      setLoading(false);
    }).catch(() => {
      if (disposed) return;
      setStorageError('无法打开项目存储。请检查浏览器是否允许 IndexedDB。');
      setLoading(false);
    });
    return () => { disposed = true; };
  }, []);

  function show(project: Project) {
    records.current.set(project.id, project);
    setProjects([...records.current.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  }

  function select(id: string | null) {
    if (job.current) return;
    setActive(id);
    setWorkError('');
    try {
      if (id) localStorage.setItem(ACTIVE_KEY, id);
      else localStorage.removeItem(ACTIVE_KEY);
    } catch {
      // The project itself lives in IndexedDB.
    }
  }

  const save: Save = async (project) => {
    const next = await putProject({ ...project, revision: revisions.current.get(project.id) ?? project.revision });
    revisions.current.set(project.id, next.revision);
    return next;
  };

  function queue(project: Project) {
    show(project);
    const pending = writes.current.then(() => save(project));
    writes.current = pending;
    void pending.catch((error: unknown) => {
      setStorageError(error instanceof Error ? error.message : '无法保存项目。');
    });
  }

  function edit(change: (project: Project) => Project) {
    if (!active || job.current) return;
    const previous = records.current.get(active);
    if (previous) queue(change(previous));
  }

  async function execute(work: Work, id = active) {
    if (!id || job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    setWorkError('');
    try {
      await writes.current;
      const previous = records.current.get(id);
      if (!previous) throw new Error('请先建立项目。');
      const perform = () => work(previous, controller.signal, async (project) => {
        const saved = await save(project);
        show(saved);
        return saved;
      });
      if (navigator.locks) {
        await navigator.locks.request(`thesis-lit:${id}`, { ifAvailable: true }, async (lock) => {
          if (!lock) throw new Error('此项目正在另一个标签页运行，请返回该标签页。');
          await perform();
        });
      } else {
        await perform();
      }
    } catch (error) {
      if (!controller.signal.aborted) setWorkError(error instanceof Error ? error.message : '任务执行失败。');
    } finally {
      job.current = null;
      setBusy(false);
    }
  }

  function create(project: Project) {
    if (loading || job.current || storageError) return;
    queue(project);
    select(project.id);
  }

  return {
    projects, project: projects.find((entry) => entry.id === active), busy, loading, storageError, workError,
    select, create, edit, execute, cancel: () => job.current?.abort(),
  };
}
