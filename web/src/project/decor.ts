/** Placement of a ready-made 3D model on the site: where it stands, how it is turned and scaled. */
import type { Decor, Project } from '../model';

let counter = 0;

export interface DecorFile {
  key: string;
  name: string;
  /** Suggested placement from the set's manifest: metres in the file's own units. */
  scale?: number;
  licence?: string;
  credit?: string;
}

export function addDecor(project: Project, file: DecorFile, at?: { x: number; y: number }): { project: Project; id: string } {
  const area = project.field ?? project.grids[0];
  // A new model stands just outside the far touchline, where it does not cover the pitch.
  const x = at?.x ?? area?.center[0] ?? 0;
  const y = at?.y ?? (area ? area.center[1] + area.height / 2 + 12 : 12);
  const id = `d${Date.now().toString(36)}${(counter++).toString(36)}`;
  const decor: Decor = {
    id,
    key: file.key,
    name: file.name,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    angle: 0,
    scale: file.scale ?? 1,
    ...(file.licence ? { licence: file.licence } : {}),
    ...(file.credit ? { credit: file.credit } : {}),
  };
  return { project: { ...project, decor: [...(project.decor ?? []), decor] }, id };
}

export function moveDecor(project: Project, id: string, to: Partial<Omit<Decor, 'id' | 'key' | 'name'>>): Project {
  return { ...project, decor: (project.decor ?? []).map((d) => (d.id === id ? { ...d, ...to } : d)) };
}

export function removeDecor(project: Project, id: string): Project {
  return { ...project, decor: (project.decor ?? []).filter((d) => d.id !== id) };
}

/** Bounding box of the site with the models on it, in plan metres — used to frame the 3D view. */
export function decorExtent(project: Project): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const list = project.decor ?? [];
  if (!list.length) return null;
  return {
    minX: Math.min(...list.map((d) => d.x)),
    minY: Math.min(...list.map((d) => d.y)),
    maxX: Math.max(...list.map((d) => d.x)),
    maxY: Math.max(...list.map((d) => d.y)),
  };
}
