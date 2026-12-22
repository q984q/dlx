/**
 * Ready-made models live in IndexedDB, not in the project file: a grandstand is tens of megabytes,
 * and the project is JSON that has to stay small enough for a link. The project keeps a key; the
 * file stays in the browser. Opening the project elsewhere shows a note instead of pretending that
 * the model is there.
 */
import type { Project } from '../model';
import type { Decor } from '../model';

const DB = 'svet-pole-models';
const STORE = 'files';
/** A model bigger than this is not taken: it would freeze the tab before it ever renders. */
export const MAX_MODEL_BYTES = 40_000_000;

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB недоступна'));
  });

async function hash(bytes: ArrayBuffer): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // Without crypto.subtle the name and size make a key: collisions here cost a wrong model, not a crash.
    return `f${bytes.byteLength.toString(36)}`;
  }
}

export interface StoredModel {
  key: string;
  name: string;
  bytes: number;
}

/** Puts the bytes of a .glb into the browser and returns their key. */
export async function saveModel(buffer: ArrayBuffer, name: string): Promise<StoredModel> {
  if (buffer.byteLength > MAX_MODEL_BYTES) {
    throw new Error(`файл ${Math.round(buffer.byteLength / 1e6)} МБ — больше ${MAX_MODEL_BYTES / 1e6} МБ, браузер его не переварит`);
  }
  const key = await hash(buffer);
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ name, bytes: buffer }, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('не удалось сохранить файл'));
  });
  db.close();
  return { key, name, bytes: buffer.byteLength };
}

/** Puts an uploaded .glb into the browser and returns its key. */
export const putModel = async (file: File): Promise<StoredModel> => saveModel(await file.arrayBuffer(), file.name);

/** The file itself, or null when this browser has never seen it. */
export async function getModel(key: string): Promise<ArrayBuffer | null> {
  try {
    const db = await open();
    const value = await new Promise<{ name: string; bytes: ArrayBuffer } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result as { name: string; bytes: ArrayBuffer } | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return value?.bytes ?? null;
  } catch {
    return null;
  }
}

/** Which of the project's models this browser actually has. */
export async function missingModels(project: Project): Promise<Decor[]> {
  const list = project.decor ?? [];
  const known = await Promise.all(list.map(async (d) => ((await getModel(d.key)) ? null : d)));
  return known.filter((d): d is Decor => d !== null);
}
