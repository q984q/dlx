/** The five surfaces a football pitch is judged on: horizontal and four vertical. */
import type { Area, Grid, Project, Vec3 } from '../model';
import { pitchFrame } from '../project/frame';
import { createEvaluator, gridPoints, stats, type Stats } from './illuminance';
import { blockerFor } from './occlusion';

/** Height of the vertical planes above the grass, m. */
export const EV_HEIGHT = 1.5;

/** `h` or a vertical plane facing one end (+u right, −u left in plan) or one side (+v up, −v down). */
export type Plane = 'h' | 'pu' | 'mu' | 'pv' | 'mv';
export const VERTICAL = ['pu', 'mu', 'pv', 'mv'] as const;
export type VerticalPlane = (typeof VERTICAL)[number];

/** The grid the norm is judged on: DIALux's playing area "(PA)" or the first one. */
export const mainGrid = (project: Project): Grid | undefined => project.grids.find((g) => g.name.includes('(PA)')) ?? project.grids[0];

export function planeNormal(field: Area, plane: Plane): Vec3 {
  if (plane === 'h') return [0, 0, 1];
  const { eu, ev } = pitchFrame(field);
  const [x, y] = plane[1] === 'u' ? eu : ev;
  const sign = plane[0] === 'p' ? 1 : -1;
  return [sign * x, sign * y, 0];
}

/** Sample points of a plane: the grid's own height, or 1.5 m above it for vertical planes. */
export const planePoints = (grid: Grid, plane: Plane, nx = grid.nx, ny = grid.ny, metric = grid.metric) =>
  gridPoints(grid, nx, ny, grid.center[2] + (plane === 'h' ? 0 : EV_HEIGHT), metric);

type Evaluator = ReturnType<typeof createEvaluator>;
/** One cached evaluator per grid, resolution and plane; replaced when the stands or buildings change. */
const cache = new WeakMap<Grid, Map<string, { shadows: string; evaluate: Evaluator }>>();

/** Maintained illuminance of the project on an nx × ny sampling of the grid. */
export function planeValues(project: Project, grid: Grid, plane: Plane = 'h', nx = grid.nx, ny = grid.ny): Float64Array {
  let mine = cache.get(grid);
  if (!mine) cache.set(grid, (mine = new Map()));
  const field = project.field ?? grid;
  const shadows = JSON.stringify([project.stands ?? [], project.buildings ?? [], field.center, field.width, field.height]);
  const metric = grid.metric;
  const key = `${plane}:${nx}x${ny}:${metric ?? 'cells'}`;
  let entry = mine.get(key);
  if (!entry || entry.shadows !== shadows) {
    const evaluate = createEvaluator(planePoints(grid, plane, nx, ny, metric), planeNormal(field, plane), blockerFor(field, project.stands, project.buildings));
    mine.set(key, (entry = { shadows, evaluate }));
  }
  return entry.evaluate(project.lums, project.types, project.maintenance);
}

/**
 * Step of the dense raster, m. The verdict on evenness is taken from it, not from the norm grid:
 * between two nodes 5,25 m apart the light dips another 10 % (audit, finding 1), and a verdict
 * that only looks at nodes calls such a pitch compliant.
 */
export const DENSE_STEP = 1;

/**
 * The dense sampling of the main grid, the same one the map shows. It is measured on the edges of
 * the rectangle even when the norm grid is measured at cell centres: the verdict must not depend on
 * where the nodes of the grid happen to sit.
 */
export function denseStats(project: Project, grid: Grid): Stats {
  const nx = Math.max(2, Math.round(grid.width / DENSE_STEP) + 1);
  const ny = Math.max(2, Math.round(grid.height / DENSE_STEP) + 1);
  return stats(planeValues(project, { ...grid, metric: 'nodes' }, 'h', nx, ny));
}

export function verticalStats(project: Project, grid: Grid): Record<VerticalPlane, Stats> {
  return Object.fromEntries(VERTICAL.map((p) => [p, stats(planeValues(project, grid, p))])) as Record<VerticalPlane, Stats>;
}
