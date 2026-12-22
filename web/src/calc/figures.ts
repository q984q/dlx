/** The figures a project is judged by. The panel, the report and the designer all use these. */
import type { Project } from '../model';
import { fieldOf } from '../project/frame';
import type { Figures } from './check';
import { glareSurvey, type GlareSurvey } from './glare';
import { gridStats } from './indoor';
import { stats, toSource } from './illuminance';
import { blockerFor } from './occlusion';
import { mainGrid, planeValues, verticalStats } from './planes';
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
 * In a room the reflected light is added: the working plane is lit directly and by the walls.
 */
export function lightFigures(project: Project, std: Standard | undefined): Omit<Figures, 'gr'> | null {
  const grid = mainGrid(project);
  if (!grid) return null;
  const direct = planeValues(project, grid);
  const eh = project.room || project.shell ? gridStats(project, direct) : stats(direct);
  // In a room the glare figure is UGR, and it is worth having even when the norm does not ask.
  const ugr = project.room ? (ugrSurvey(project, project.room)?.max ?? undefined) : undefined;
  return { eh, ev: std?.ev ? verticalStats(project, grid) : undefined, ugr };
}

export function figuresFor(project: Project, std: Standard, reflectance: number): Figures {
  return { ...lightFigures(project, std)!, gr: projectGlare(project, reflectance)?.max };
}
