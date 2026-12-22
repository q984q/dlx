/**
 * Picking a wall-mounted scheme: how many floodlights to hang on each wall and how far across the
 * pitch to aim them, so that the norm is met without a single mast standing on the ground.
 */
import { gridStats } from '../calc/indoor';
import { mainGrid, planeValues } from '../calc/planes';
import type { LumType, Project } from '../model';
import { placeOnWalls, wallsOf, type WallPlacement } from '../project/court';

export interface WallFit {
  project: Project;
  place: WallPlacement;
  /** Figures with the reflected light, lx. */
  avg: number;
  /** min / max. */
  u1: number;
  /** min / average — the ratio the norms call Емин/Еср. */
  u0: number;
  /** kW. */
  power: number;
  count: number;
  /** The norm is met by this scheme. */
  met: boolean;
}

export interface WallTask {
  type: LumType;
  /** What the norm asks for. */
  need: { avg: number; u2?: number };
  /** Mounting heights to try, m; the wall height when absent. */
  heights?: number[];
  maxLong?: number;
  maxShort?: number;
}

/** The cheapest scheme of wall-mounted floodlights that meets the norm, or the best it could do. */
export function fitWalls(project: Project, task: WallTask): WallFit | null {
  const grid = mainGrid(project);
  const wall = wallsOf(project);
  if (!grid || !wall) return null;
  const heights = [...new Set((task.heights ?? [wall.height]).map((h) => Math.max(1.5, Math.min(wall.height, h))))];
  const spreads = [0.3, 0.45, 0.6, 0.75];
  const aims = ['near', 'across'] as const;
  let best: WallFit | null = null;
  let fallback: WallFit | null = null;

  for (const height of heights) {
    for (let long = 2; long <= (task.maxLong ?? 12); long++) {
      for (let short = 0; short <= (task.maxShort ?? 4); short++) {
        for (const aim of aims) {
          for (const spread of spreads) {
          const place: WallPlacement = { long, short, height, type: task.type, spread, aim };
          const candidate = placeOnWalls(project, place);
          const values = planeValues(candidate, grid);
          const s = gridStats(candidate, values);
          const power = candidate.lums.reduce((sum, l) => sum + l.power, 0) / 1000;
          const fit: WallFit = {
            project: candidate,
            place,
            avg: s.avg,
            u1: s.u1,
            u0: s.u0,
            power,
            count: candidate.lums.length,
            met: false,
          };
          const ok = s.avg >= task.need.avg && (task.need.u2 === undefined || s.u0 >= task.need.u2);
          if (ok) {
            fit.met = true;
            // Fewer lamps first, then less power.
            if (!best || fit.count < best.count || (fit.count === best.count && fit.power < best.power)) best = fit;
          } else if (
            !fallback ||
            // The best near miss: the highest average if it is still short of the norm, otherwise
            // the most even of those that have the level.
            (s.avg >= task.need.avg ? s.u0 > fallback.u0 : s.avg > fallback.avg)
          ) {
            fallback = fit;
          }
          }
        }
      }
    }
  }
  return best ?? fallback;
}
