/**
 * Calculation planes the user draws himself.
 *
 * A plane is the same `Grid` the project already carries: a centre, two unit axes (so a plane can
 * be turned), its size and its sampling. That means a hand-drawn plane is judged by exactly the
 * same code as the one that came from DIALux — same evaluator, same tables, same report.
 *
 * Nothing here mutates: every function returns a new project, so undo works as it does elsewhere.
 */
import type { Grid, Project, Vec3 } from '../model';
import { aimAt, aimPoint } from '../calc/orientation';

/** A rectangle drawn on the plan, in world metres: two opposite corners, in any order. */
export interface Corners {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PlaneShape {
  /** Centre on the plan, m. */
  x?: number;
  y?: number;
  width: number;
  height: number;
  /** Turn about the vertical, radians. */
  angle?: number;
  /** Height of the plane above the datum, m. */
  z?: number;
  nx?: number;
  ny?: number;
}

export interface PlanePatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
  z?: number;
  nx?: number;
  ny?: number;
  name?: string;
  /** Underlay of the plane; an empty string means «as the object». */
  marking?: string;
}

/** The smallest and the largest plane the panel accepts, m. */
export const MIN_PLANE = 0.5;
export const MAX_PLANE = 500;

/** Turn of a plane in radians, read back from its axes. */
export const planeAngle = (grid: Pick<Grid, 'ax' | 'ay'>) => Math.atan2(grid.ax[1], grid.ax[0]);

/** Two unit axes of a plane turned by `angle` radians; the same convention as the pitch frame. */
export function planeAxes(angle: number): { ax: [number, number, number]; ay: [number, number, number] } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { ax: [cos, sin, 0], ay: [-sin, cos, 0] };
}

/**
 * Points the sampler is asked for. The rule is the one the project raster already uses
 * (`gridSize` in project/edit): the step grows with the size, 0,2 m × 5^lg(L), so a small court is
 * sampled finely and a stadium coarsely. Odd counts keep the centre of the plane among the points.
 * The ceiling keeps a table readable when someone draws a plane over a whole site.
 */
export function sampleSize(width: number, height: number): [number, number] {
  const step = 0.2 * 5 ** Math.log10(Math.max(width, height, MIN_PLANE));
  const odd = (v: number, cap: number) => Math.min(cap, Math.max(5, 2 * Math.round((v - 1) / 2) + 1));
  return [odd(width / step, 61), odd(height / step, 41)];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The grid of a plane with the given shape, keeping the fields the caller owns (id, name, saved). */
export function planeGrid(base: Grid, patch: PlanePatch): Grid {
  const width = clamp(patch.width ?? base.width, MIN_PLANE, MAX_PLANE);
  const height = clamp(patch.height ?? base.height, MIN_PLANE, MAX_PLANE);
  const angle = patch.angle ?? planeAngle(base);
  const { ax, ay } = planeAxes(angle);
  const [nx, ny] = sampleSize(width, height);
  return {
    ...base,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.marking !== undefined ? { marking: patch.marking || undefined } : {}),
    center: [patch.x ?? base.center[0], patch.y ?? base.center[1], patch.z ?? base.center[2]],
    ax,
    ay,
    width,
    height,
    nx: clamp(patch.nx ?? nx, 2, 80),
    ny: clamp(patch.ny ?? ny, 2, 80),
  };
}

/** Rounds a size the mouse gives to the centimetre, so a drawn plane reads 20,4 × 10,8 m. */
const round = (v: number) => Math.round(v * 100) / 100;

/** A grid for a rectangle dragged on the plan: sizes from the corners, axes along the world. */
export function gridFromCorners(project: Project, corners: Corners, id: string, name: string): Grid {
  const x0 = Math.min(corners.x0, corners.x1);
  const x1 = Math.max(corners.x0, corners.x1);
  const y0 = Math.min(corners.y0, corners.y1);
  const y1 = Math.max(corners.y0, corners.y1);
  const width = clamp(round(x1 - x0), MIN_PLANE, MAX_PLANE);
  const height = clamp(round(y1 - y0), MIN_PLANE, MAX_PLANE);
  const [nx, ny] = sampleSize(width, height);
  return {
    id,
    name,
    center: [(x0 + x1) / 2, (y0 + y1) / 2, project.field?.center[2] ?? 0],
    ax: [1, 0, 0],
    ay: [0, 1, 0],
    width,
    height,
    nx,
    ny,
  };
}

/** «Плоскость 1», «Плоскость 2»… — the first number no plane of the project uses yet. */
export function planeName(project: Project): string {
  const used = new Set(project.grids.map((g) => g.name));
  let n = 1;
  while (used.has(`Плоскость ${n}`)) n++;
  return `Плоскость ${n}`;
}

const usedId = (project: Project, id: string) => project.grids.some((g) => g.id === id);

/** An id no grid of the project carries, e.g. «p1» or «p7». */
function newId(project: Project): string {
  let n = project.grids.length + 1;
  while (usedId(project, `p${n}`)) n++;
  return `p${n}`;
}

/** Adds a plane to the project and returns it with the new grid. */
export function addPlane(project: Project, shape: PlaneShape, name = planeName(project)): { project: Project; grid: Grid } {
  const id = newId(project);
  const angle = shape.angle ?? 0;
  const [nx, ny] = sampleSize(shape.width, shape.height);
  const base: Grid = {
    id,
    name,
    center: [shape.x ?? 0, shape.y ?? 0, shape.z ?? project.field?.center[2] ?? 0],
    ...planeAxes(angle),
    width: shape.width,
    height: shape.height,
    nx: shape.nx ?? nx,
    ny: shape.ny ?? ny,
  };
  const grid = planeGrid(base, { ...shape, angle });
  return { project: { ...project, grids: [...project.grids, grid] }, grid };
}

/** A plane dragged on the plan with the mouse. */
export function addPlaneFromCorners(project: Project, corners: Corners, name = planeName(project)): { project: Project; grid: Grid } {
  const grid = gridFromCorners(project, corners, newId(project), name);
  return { project: { ...project, grids: [...project.grids, grid] }, grid };
}

/** Where a point of the plan sits on a plane: along its axes from the centre, m. */
function localOn(grid: Grid, x: number, y: number): [number, number] {
  const dx = x - grid.center[0];
  const dy = y - grid.center[1];
  return [dx * grid.ax[0] + dy * grid.ax[1], dx * grid.ay[0] + dy * grid.ay[1]];
}

/** The world point of a place on a plane; the inverse of `localOn`. */
function worldOn(grid: Grid, u: number, v: number): [number, number] {
  return [grid.center[0] + grid.ax[0] * u + grid.ay[0] * v, grid.center[1] + grid.ax[1] * u + grid.ay[1] * v];
}

/**
 * Carries the masts bound to a plane from its old shape to the new one. A mounting point moves with
 * the same map as the rectangle — shifted, turned, stretched — and every aim point moves with it, so
 * the light keeps falling where it fell before. The height of the plane does not lift the masts:
 * they stand on the ground, and a working plane hung at 0,8 m is still lit from the same poles.
 */
function carryMasts(project: Project, before: Grid, after: Grid): Project {
  const lums = project.lums.map((lum) => {
    if (lum.plane !== before.id) return lum;
    const [u, v] = localOn(before, lum.pos[0], lum.pos[1]);
    const [x, y] = worldOn(after, u, v);
    const pos: Vec3 = [x, y, lum.pos[2]];
    const target = aimPoint(lum.pos, lum.rot, before.center[2]);
    if (!target) return { ...lum, pos };
    const [tu, tv] = localOn(before, target[0], target[1]);
    const [tx, ty] = worldOn(after, tu, tv);
    return { ...lum, pos, rot: aimAt(pos, lum.rot, [tx, ty, after.center[2]]) };
  });
  return { ...project, lums };
}

/**
 * Changes a plane. Its remembered DIALux values are dropped, because they belonged to the old
 * shape: a table of numbers that no longer matches its rectangle would be a lie. The masts bound to
 * the plane go with it — see `docs/Выбор объектов и плоскости.md`.
 */
export function updatePlane(project: Project, id: string, patch: PlanePatch): Project {
  const before = project.grids.find((g) => g.id === id);
  if (!before) return project;
  const grid: Grid = { ...planeGrid(before, patch), saved: undefined };
  const grids = project.grids.map((g) => (g.id === id ? grid : g));
  return carryMasts({ ...project, grids }, before, grid);
}

/** Moves a plane with its centre, keeping sizes and turn; its masts go along. */
export const movePlane = (project: Project, id: string, x: number, y: number): Project => updatePlane(project, id, { x, y });

/**
 * Removes a plane. The last one is never removed: a project without a surface has nothing to judge.
 * The masts bound to the plane go with it — they were standing on it and lighting it.
 */
export function removePlane(project: Project, id: string): Project {
  if (project.grids.length <= 1) return project;
  return {
    ...project,
    grids: project.grids.filter((g) => g.id !== id),
    lums: project.lums.filter((l) => l.plane !== id),
  };
}

/** Copies a plane, shifted by a metre so that it does not sit exactly on the original. */
export function duplicatePlane(project: Project, id: string): { project: Project; grid?: Grid } {
  const source = project.grids.find((g) => g.id === id);
  if (!source) return { project };
  const copy: Grid = {
    ...source,
    id: newId(project),
    name: planeName(project),
    center: [source.center[0] + 1, source.center[1] + 1, source.center[2]],
    saved: undefined,
  };
  // A plane is copied with its masts: a second court beside the first comes with its own columns,
  // each copy on its own plane, so the two can be moved apart later.
  const bound = project.lums.filter((l) => l.plane === source.id);
  const poles = new Map<number, number>();
  let lum = project.lums.reduce((n, l) => Math.max(n, l.id + 1), 0);
  let pole = project.lums.reduce((n, l) => Math.max(n, l.poleId + 1), 0);
  const copies = bound.map((l) => {
    if (!poles.has(l.poleId)) poles.set(l.poleId, pole++);
    return { ...l, id: lum++, poleId: poles.get(l.poleId)!, plane: copy.id, pos: [l.pos[0] + 1, l.pos[1] + 1, l.pos[2]] as Vec3 };
  });
  return { project: { ...project, grids: [...project.grids, copy], lums: [...project.lums, ...copies] }, grid: copy };
}

/** The plane the panel and the plan work with: the chosen one, or the first. */
export const planeOf = (project: Project, id: string | null | undefined): Grid | undefined =>
  project.grids.find((g) => g.id === id) ?? project.grids[0];
