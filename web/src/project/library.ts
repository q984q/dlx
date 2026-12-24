/**
 * Projects kept in the browser. This is the safety net under «Помещение», «Новая площадка» and
 * opening another file: the project you were working on stays here and can be opened again.
 * A handful of the newest projects, each up to a megabyte and a half — the browser storage is small.
 */
import type { Project } from '../model';

const KEY = 'svet-pole:library';
const LIMIT = 6;
const MAX_BYTES = 1_500_000;

export interface SavedProject {
  id: string;
  name: string;
  /** When it was put away, ms. */
  at: number;
  /** Size of the stored text, bytes. */
  size: number;
  data: string;
}

const sameProject = (a: Project, b: Project) => a.name === b.name && a.source === b.source;

export function readLibrary(): SavedProject[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedProject[]) : [];
    return Array.isArray(list) ? list.filter((p) => typeof p?.data === 'string') : [];
  } catch {
    return [];
  }
}

export interface KeepResult {
  /** The list as it is stored now. */
  library: SavedProject[];
  /** False when the project did not go in: the user must be told, or the work is lost silently. */
  saved: boolean;
  /** Why it did not go in, in words for the user. */
  reason?: string;
}

/** Puts the project into the list, replacing an older copy of the same project. */
export function keepProject(project: Project): KeepResult {
  const list = readLibrary();
  let data: string;
  try {
    data = JSON.stringify(project);
  } catch {
    return { library: list, saved: false, reason: 'проект не переводится в текст' };
  }
  if (data.length > MAX_BYTES) return { library: list, saved: false, reason: 'проект больше 1,5 МБ' };
  const id = `${project.name}|${project.source}`;
  const entry: SavedProject = { id, name: project.name, at: Date.now(), size: data.length, data };
  const next = [entry, ...list.filter((p) => p.id !== id)].slice(0, LIMIT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    return { library: next, saved: true };
  } catch {
    // Место кончилось: оставляем хотя бы то, что уже лежало, и говорим об этом.
    const smaller = next.slice(0, 2);
    try {
      localStorage.setItem(KEY, JSON.stringify(smaller));
      return { library: smaller, saved: false, reason: 'в браузере кончилось место' };
    } catch {
      return { library: list, saved: false, reason: 'браузер запрещает хранение данных' };
    }
  }
}

/** The project from the list, or null if the entry is broken. */
export function projectFromLibrary(entry: SavedProject): Project | null {
  try {
    const parsed = JSON.parse(entry.data) as Project;
    return parsed?.format === 'dlx-web/1' && Array.isArray(parsed.lums) && parsed.grids?.length ? parsed : null;
  } catch {
    return null;
  }
}

export function forgetProject(id: string): { library: SavedProject[]; error?: string } {
  const next = readLibrary().filter((p) => p.id !== id);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    return { library: next };
  } catch {
    return { library: next, error: 'Браузер не дал убрать проект из списка.' };
  }
}

export const isSameProject = sameProject;
