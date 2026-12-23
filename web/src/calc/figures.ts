/** The figures a project is judged by. The panel, the report and the designer all use these. */
import type { Project } from '../model';
import { fieldOf } from '../project/frame';
import type { Figures } from './check';
import { glareSurvey, type GlareSurvey } from './glare';
import { enclosure, gridStats, roomLight } from './indoor';
import { stats, toSource } from './illuminance';
import { blockerFor } from './occlusion';
import { denseStats, mainGrid, planeValues, verticalStats } from './planes';
import { ugrSurvey } from './ugr';
import type { Standard } from './standards';

/** Glare rating over the pitch; `avg` is the average illuminance that lights the surroundings. */
export function projectGlare(project: Project, reflectance: number): GlareSurvey | null {
  const grid = mainGrid(project);
  const field = fieldOf(project);
  if (!grid || !field || !project.lums.length) return null;
  const types = new Map(project.types.map((t) => [t.id, t]));
  const sources = project.lums.flatMap((l) => (types.has(l.typeId) ? [toSource(l, types.get(l.typeId)!)] : []));
  const avg = stats(planeValues(project, grid)).avg;
  return glareSurvey(field, sources, avg, reflectance, project.maintenance, blockerFor(field, project.stands, project.buildings));
}

/**
 * Illuminance on the main grid, plus the vertical planes when the standard asks for them.
 *
 * The verdict on evenness rests on the light itself, never on the reflected addition:
 * - outdoors the minimum comes from a 1 m raster, so the darkest strip between two nodes counts;
 * - in a room the reflected light is an average constant added to every point, which lifts the
 *   ratio without lifting the real unevenness, so uniformity is judged on the direct light while
 *   the averages keep the reflected part (audit, finding 5).
 */
export function lightFigures(project: Project, std: Standard | undefined): Omit<Figures, 'gr'> | null {
  const grid = mainGrid(project);
  if (!grid) return null;
  const direct = planeValues(project, grid);
  const plain = stats(direct);
  const room = enclosure(project);
  const total = room ? gridStats(project, direct, room) : plain;

  const judged = room
    ? { u0: plain.u0, u1: plain.u1, min: plain.min, basis: 'direct' as const }
    : (() => {
        // The grid minimum is kept in the picture; the raster minimum is what the norm is about.
        const dense = denseStats(project, grid);
        const min = Math.min(plain.min, dense.min);
        return { u0: total.avg ? min / total.avg : 0, u1: total.max ? min / total.max : 0, min, basis: 'dense' as const };
      })();

  // прицельная площадь: свет на свободной зоне вокруг поля (EN 12193, приложение A).
  const taGrid = project.grids.find((g) => /\(TA\)/i.test(g.name));
  const ta = taGrid && !room ? gridStats(project, planeValues(project, taGrid), room) : undefined;

  // In a room the glare figure is UGR, and it is worth having even when the norm does not ask.
  const ugr = project.room ? (ugrSurvey(project, project.room)?.max ?? undefined) : undefined;
  return {
    eh: judged.basis === 'dense' ? { ...total, min: judged.min, u0: judged.u0, u1: judged.u1 } : total,
    direct: room ? plain : undefined,
    judged,
    reflected: room ? roomLight(project, room)?.indirect : undefined,
    ev: std?.ev ? verticalStats(project, grid) : undefined,
    ta,
    ugr,
  };
}

export function figuresFor(project: Project, std: Standard, reflectance: number): Figures {
  return { ...lightFigures(project, std)!, gr: projectGlare(project, reflectance)?.max };
}
