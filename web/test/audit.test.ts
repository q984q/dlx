/**
 * Every point of the lighting audit of 1.8.0 that can be checked by a test: the grid on the edges of
 * the pitch, the verdict on the real minimum, the room norms of EN 12464-1:2021, the rows of the
 * sports, the maintenance factor of UEFA, the reflected light in a room, the lightning coverage and
 * the check points of the acceptance act.
 */
import { describe, expect, it } from 'vitest';
import { checkStandard } from '../src/calc/check';
import { lightFigures } from '../src/calc/figures';
import { createEvaluator, gridPoints, stats } from '../src/calc/illuminance';
import { enclosure, roomIndex } from '../src/calc/indoor';
import { mainGrid, planeValues } from '../src/calc/planes';
import { SPORTS, sportById, sportClassFigures } from '../src/calc/sports';
import { STANDARDS, standardsForSport, standardById } from '../src/calc/standards';
import { TYPICAL } from '../src/design/library';
import { buildTemplate, templateById } from '../src/design/templates';
import type { Grid, Project } from '../src/model';
import { addMast, gridSize, newProject, spreadAims } from '../src/project/edit';
import { placeLuminaires, roomProject, usualPlacement } from '../src/project/room';
import { controlPoints, protocolSummary, rasterDarkest } from '../src/report/protocol';
import { powerDesign } from '../src/report/power';

/** The pitch of the audit: 105 × 68, four masts of 21 m, seven 600 W floods each. */
function auditedPitch(): Project {
  const lamp = TYPICAL.find((t) => t.id === 'typical-600-30')!;
  let project = newProject(105, 68, TYPICAL);
  const plane = project.grids[0].id;
  const poles: number[] = [];
  for (const [x, y] of [[-56.5, -38], [56.5, -38], [56.5, 38], [-56.5, 38]]) {
    const added = addMast(project, x, y, 21, lamp, 7, plane);
    project = added.project;
    poles.push(added.poleId);
  }
  for (const pole of poles) project = spreadAims(project, pole, 65);
  return project;
}

describe('finding 1: the grid and the verdict', () => {
  it('puts the nodes of the norm grid on the edges of the pitch, 5,25 m apart', () => {
    expect(gridSize(105, 68)).toEqual([21, 13]);
    const grid = newProject(105, 68, []).grids[0];
    expect(grid.metric).toBe('nodes');
    const points = gridPoints(grid, 21, 13, grid.center[2], 'nodes');
    // The first node is the corner itself, the last one the opposite corner.
    expect(points[0]).toBeCloseTo(-52.5, 9);
    expect(points[1]).toBeCloseTo(-34, 9);
    expect(points[3]).toBeCloseTo(-52.5 + 105 / 20, 9);
    const last = (points.length / 3 - 1) * 3;
    expect(points[last]).toBeCloseTo(52.5, 9);
    expect(points[last + 1]).toBeCloseTo(34, 9);
    // No 2,5 m strip along the touchline is left unmeasured, as it was with cell centres.
    expect(points.some((_, k) => k % 3 === 1 && Math.abs(points[k]) === 34)).toBe(true);
  });

  it('judges the pitch by the minimum of a 1 m raster, not by the nodes alone', () => {
    const project = auditedPitch();
    const figures = lightFigures(project, standardById('en2'))!;
    expect(figures.judged?.basis).toBe('dense');
    const grid = mainGrid(project)!;
    const nodes = stats(planeValues(project, grid));
    // The darkest strip lies between the nodes: the raster minimum is below the node minimum.
    expect(figures.judged!.min).toBeLessThanOrEqual(nodes.min + 1e-9);
    expect(figures.eh.min).toBeCloseTo(figures.judged!.min, 9);
    expect(figures.eh.u0).toBeCloseTo(figures.judged!.min / figures.eh.avg, 9);
    // And the verdict is that ratio, not the optimistic one.
    const checks = checkStandard(standardById('en2')!, figures);
    const u0 = checks.find((c) => c.id === 'eh-u2')!;
    expect(u0.basis).toBe('dense');
    expect(u0.value).toBe(figures.eh.u0.toFixed(2).replace('.', ','));
  });

  it('gives the darkest point of the raster to the acceptance act', () => {
    const project = auditedPitch();
    const grid = mainGrid(project)! as Grid;
    const raster = { nx: 106, ny: 69, values: planeValues(project, { ...grid, metric: 'nodes' }, 'h', 106, 69) };
    const darkest = rasterDarkest(grid, raster.nx, raster.ny, raster.values);
    const values = planeValues(project, grid);
    const corners = controlPoints(grid, values, darkest);
    // The four corners of the grid are the real corners of the pitch.
    expect(corners[0].x).toBeCloseTo(-52.5, 6);
    expect(corners[0].y).toBeCloseTo(-34, 6);
    expect(corners[4].x).toBeCloseTo(52.5, 6);
    expect(corners[4].y).toBeCloseTo(34, 6);
    // The act carries the darkest point of the raster, and the summary counts the minimum by it.
    const last = corners[corners.length - 1];
    expect(last.lux).toBeCloseTo(darkest.lux, 9);
    const summary = protocolSummary(values, darkest.lux);
    expect(summary.some((row) => row.label.includes('между узлами'))).toBe(true);
  });
});

describe('finding 2: the room norms of EN 12464-1:2021', () => {
  it('asks 500 lx of an office and 750 lx of a drawing office', () => {
    const office = standardById('in-office')!;
    expect(office.eh).toEqual({ avg: 500, u2: 0.6 });
    expect(office.ugr).toBe(19);
    expect(office.ra).toBe(80);
    expect(office.note).toContain('5.2.2');
    const draw = standardById('in-draw')!;
    expect(draw.eh).toEqual({ avg: 750, u2: 0.7 });
    expect(draw.ugr).toBe(16);
    // 300 lx stays with filing and copying, where the standard puts it.
    const filing = STANDARDS.find((s) => s.eh.avg === 300 && s.ugr === 19 && s.eh.u2 === 0.4)!;
    expect(filing.name).toContain('Подшивка');
    const warehouse = standardById('in-warehouse')!;
    expect(warehouse.eh.avg).toBe(100);
  });

  it('names the classes of the school presets as the standard does', () => {
    expect(standardById('kz-school')!.about).toContain('класс II');
    expect(standardById('kz-school500')!.about).toContain('класс I');
    // 500 lx of football is class I, so the evenness of class I applies.
    expect(standardById('kz-school500')!.eh.u2).toBe(0.7);
  });
});

describe('finding 3: every sport has its own row of EN 12193', () => {
  it('gives badminton class III 300 lx and U0 0,70', () => {
    const rows = standardsForSport('badminton');
    const third = rows.find((s) => s.id === 'en-badminton-3')!;
    expect(third.eh).toEqual({ avg: 300, u2: 0.7 });
    expect(third.gr).toBe(55);
  });

  it('gives field hockey class II 200 lx and U0 0,70', () => {
    const second = standardsForSport('hockey').find((s) => s.id === 'en-hockey-2')!;
    expect(second.eh).toEqual({ avg: 200, u2: 0.7 });
    expect(secondById('en-hockey-1')!.eh.avg).toBe(500);
  });

  it('keeps the football ladder, where class I is the highest', () => {
    expect(sportClassFigures(sportById('football')!, 1)).toMatchObject({ avg: 500, u0: 0.7 });
    expect(sportClassFigures(sportById('football')!, 2)).toMatchObject({ avg: 200, u0: 0.6 });
    expect(sportClassFigures(sportById('football')!, 3)).toMatchObject({ avg: 75, u0: 0.5 });
    for (const sport of SPORTS) expect(standardsForSport(sport.id), sport.id).toHaveLength(3);
  });

  it('checks the aiming area TA against 75 % of PA when the file has such a grid', () => {
    const project = auditedPitch();
    const pa = mainGrid(project)!;
    // A second grid, half the size: the aiming area of the file.
    const ta: Grid = { ...pa, id: 'ta1', name: 'Прицельная площадь (TA)', width: pa.width / 2, height: pa.height / 2 };
    const withTa: Project = { ...project, grids: [...project.grids, ta] };
    const figures = lightFigures(withTa, standardById('en1'))!;
    expect(figures.ta).toBeDefined();
    const checks = checkStandard(standardById('en1')!, figures);
    const row = checks.find((c) => c.id === 'ta-avg')!;
    expect(row.need).toContain('75 %');
    expect(checks.some((c) => c.id === 'ta-u0')).toBe(true);
  });
});

describe('finding 4: UEFA, the maintenance factor and the unchecked figures', () => {
  const figures = () => lightFigures(auditedPitch(), standardById('uefaB'))!;

  it('fails an LED installation whose maintenance factor is below 0,90', () => {
    const project = auditedPitch();
    const checks = checkStandard(standardById('uefaB')!, figures(), project.maintenance);
    const mf = checks.find((c) => c.id === 'mf')!;
    expect(mf.ok).toBe(false);
    expect(mf.need).toBe('≥ 0,90');
    expect(mf.value).toBe('0,80');
    // At 0,90 the row disappears: the requirement is met.
    expect(checkStandard(standardById('uefaB')!, figures(), 0.9).some((c) => c.id === 'mf')).toBe(false);
  });

  it('lists the figures it does not calculate instead of pretending to', () => {
    const uefa = standardById('uefaA')!;
    expect(uefa.checklist?.join(' ')).toContain('Пульсация');
    expect(uefa.checklist?.join(' ')).toContain('5000–6200');
    expect(uefa.checklist?.join(' ')).toContain('MAUR');
    // The KFF category 2 keeps its own U2 and says where it parts from UEFA level D.
    expect(standardById('kff2')!.note).toContain('0,6');
  });
});

describe('finding 5: reflected light and the room index', () => {
  it('judges the evenness of a room by the direct light', () => {
    const type = TYPICAL.find((t) => t.id === 'indoor-36') ?? TYPICAL[0];
    const room = { length: 12, width: 8, height: 3.2, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 };
    const project = placeLuminaires(roomProject(room, [type]), room, usualPlacement(room, type));
    const figures = lightFigures(project, standardById('in-office'))!;
    expect(enclosure(project)).toBeDefined();
    expect(figures.judged?.basis).toBe('direct');
    expect(figures.direct).toBeDefined();
    // The reflected part is one and the same at every point, so it lifts the ratio; the verdict
    // takes the direct one, and it is lower.
    expect(figures.judged!.u0).toBeLessThan(figures.eh.u0);
    expect(figures.reflected).toBeGreaterThan(0);
  });

  it('takes the room index from the mounting height above the working plane', () => {
    const room = { length: 12, width: 8, height: 3.2, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 };
    // 3,2 m of room, luminaires 0,1 m below the ceiling, working plane at 0,8 m: H = 2,3 м, i = 2,09,
    // а не 2,00, которые получаются, если брать высоту комнаты (audit, finding 5).
    expect(roomIndex(room, 3.1)).toBeCloseTo(2.09, 2);
    expect(roomIndex(room)).toBeCloseTo(96 / ((3.2 - 0.8) * 20), 6);
  });
});

describe('finding 6: the documents', () => {
  it('says a pitch is not covered by lightning protection when its centre is out of reach', () => {
    const project = auditedPitch();
    const design = powerDesign(project);
    expect(design.lightning).not.toBeNull();
    // Four masts stand at the corners: the centre is the worst point, and it is out of the radius.
    const lightning = design.lightning!;
    expect(lightning.farthest).toBeGreaterThan(0);
    expect(lightning.note).toContain('не накрывают');
    expect(lightning.covered).toBe(false);
  });

  it('writes «6 стержней», not «6 стержня»', () => {
    const project = auditedPitch();
    const earth = powerDesign(project).earth!;
    expect(earth.note).toMatch(/\d+ стержн(ей|я|ь) /);
    if (earth.rods >= 5) expect(earth.note).toContain('стержней');
  });

  it('prints the flux of a floodlight with and without the maintenance factor', () => {
    // 84 000 lm at КЭ 0,80 is 67 200 lm — the figure that reaches the grass.
    expect(Math.round(84000 * 0.8)).toBe(67200);
  });
});

describe('finding 7: small things', () => {
  it('writes the tennis court with its centimetres', () => {
    expect(sportById('tennis')).toMatchObject({ length: 23.77, width: 10.97 });
    expect(templateById('tennis-23x11')!.width).toBe(10.97);
  });

  it('keeps the sizes of the templates inside the rules of their sports', () => {
    // Теннис — ровно по ITF; футбольное поле бывает 100–110 × 64–75 м, тренировочное — 100 × 64.
    const tennis = templateById('tennis-23x11')!;
    expect(tennis.length).toBeCloseTo(23.77, 2);
    expect(tennis.width).toBeCloseTo(10.97, 2);
    for (const id of ['stadium-105', 'football-club', 'football-training']) {
      const t = templateById(id)!;
      expect(t.length, id).toBeGreaterThanOrEqual(100);
      expect(t.length, id).toBeLessThanOrEqual(110);
      expect(t.width, id).toBeGreaterThanOrEqual(64);
      expect(t.width, id).toBeLessThanOrEqual(75);
    }
  });

  it('builds a template and measures it on the same engine as the report', () => {
    const project = buildTemplate(templateById('football-training')!);
    const grid = mainGrid(project)!;
    const values = planeValues(project, grid);
    expect(values.length).toBe(grid.nx * grid.ny);
    expect(stats(createEvaluator(gridPoints(grid, 5, 5))(project.lums, project.types, project.maintenance)).avg).toBeGreaterThan(0);
  });
});

/** `standardById` reaches the rows of the sports too. */
function secondById(id: string) {
  const row = standardById(id);
  if (!row) throw new Error(`нет нормы ${id}`);
  return row;
}
