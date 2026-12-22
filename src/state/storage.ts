import type { Project } from '../core/project';

/** Проекты хранятся в IndexedDB этого браузера и никуда не отправляются. */

export interface SavedProject {
  key: string;
  project: Project;
  origin: string;
  updatedAt: number;
}

const STORE = 'projects';
let connection: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('svetopole', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB недоступна'));
  });
  return connection;
}

async function run<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ошибка IndexedDB'));
  });
}

export const saveProject = (p: SavedProject): Promise<unknown> => run('readwrite', (s) => s.put(p));
export const deleteProject = (key: string): Promise<unknown> => run('readwrite', (s) => s.delete(key));
export const listProjects = async (): Promise<SavedProject[]> =>
  (await run('readonly', (s) => s.getAll() as IDBRequest<SavedProject[]>)).sort((a, b) => b.updatedAt - a.updatedAt);
