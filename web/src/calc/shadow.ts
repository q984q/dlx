import type { Grid, Project } from '../model';
import { fieldOf } from '../project/frame';
import { gridPoints, illuminanceFrom, toSource } from './illuminance';
import { blockerFor } from './occlusion';

/** Share of the direct light each cell of the grid loses to stands, canopies and buildings. */
export interface ShadowMap {
  grid: Grid;
  nx: number;
  ny: number;
  /** Row-major over the grid, 0 = nothing in the way, 1 = all the light is cut. */
  values: Float32Array;
}

/**
 * What the solids in the project take away from the light that reaches the grass, cell by cell.
 * The share is weighted by the illuminance of every luminaire, so a blocked luminaire close to the
 * cell counts more than a distant one — the same test the pitch calculation itself uses.
 */
export function shadowMap(project: Project, grid: Grid, nx: number, ny: number): ShadowMap | undefined {
  const blocker = blockerFor(fieldOf(project), project.stands, project.buildings);
  const types = new Map(project.types.map((t) => [t.id, t]));
  const sources = project.lums.flatMap((l) => (types.has(l.typeId) ? [toSource(l, types.get(l.typeId)!)] : []));
  if (!blocker || !sources.length) return undefined;
  const points = gridPoints(grid, nx, ny);
  const values = new Float32Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) {
    const x = points[k * 3];
    const y = points[k * 3 + 1];
    const z = points[k * 3 + 2];
    let free = 0;
    let lost = 0;
    for (const s of sources) {
      const e = illuminanceFrom(s, x, y, z, [0, 0, 1]);
      if (e <= 0) continue;
      if (blocker(s.x, s.y, s.z, x, y, z)) lost += e;
      else free += e;
    }
    values[k] = free + lost > 0 ? lost / (free + lost) : 0;
  }
  return { grid, nx, ny, values };
}
