/** A generic floodlit pitch for the welcome screen; not one of the user's projects. */
import type { LumType, Project } from '../model';
import { addMast, newProject } from './edit';

export function demoProject(): Project {
  const gamma = Array.from({ length: 19 }, (_, k) => k * 5);
  const type: LumType = {
    id: 'demo',
    name: 'Прожектор',
    // cos³⁰ distribution that emits its whole flux downwards.
    photometry: { c: [0], g: gamma, i: [gamma.map((g) => 4934 * Math.cos((g * Math.PI) / 180) ** 30)] },
    flux: 160000,
    power: 1200,
    lumArea: [0.5, 0.4],
    offset: 0.15,
    source: 'ies',
  };
  let project = newProject(105, 68, [type]);
  for (const [x, y] of [[-55, -42], [55, -42], [-55, 42], [55, 42]]) project = addMast(project, x, y, 30, type, 24).project;
  // Its own name, so that a demo in «Мои проекты» is not taken for work of the user.
  return { ...project, name: 'Пример: стадион 105 × 68' };
}
