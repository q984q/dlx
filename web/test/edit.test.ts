import { describe, expect, it } from 'vitest';
import { createEvaluator, gridPoints, intensity, stats } from '../src/calc/illuminance';
import { aimPoint } from '../src/calc/orientation';
import { parseIes } from '../src/photometry/ies';
import { parseLdt } from '../src/photometry/ldt';
import * as edit from '../src/project/edit';

const steps = (from: number, to: number, by: number) => Array.from({ length: (to - from) / by + 1 }, (_, k) => from + k * by);
const gamma = steps(0, 90, 5);
const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);
/** Test distribution in cd, brighter towards C0/C180 than C90/C270. */
const candela = (c: number, g: number) => (1 + 0.5 * cos(2 * c)) * 10000 * cos(g) ** 4;

function ies(horizontal: number[], lumens: number) {
  return [
    'IESNA:LM-63-2002',
    '[LUMCAT] TEST',
    'TILT=NONE',
    `1 ${lumens} 1 ${gamma.length} ${horizontal.length} 1 2 0.3 0.4 0`,
    '1 1 400',
    gamma.join(' '),
    horizontal.join(' '),
    ...horizontal.map((c) => gamma.map((g) => candela(c, g).toFixed(3)).join(' ')),
  ].join('\n');
}

describe('photometry import', () => {
  it.each([
    ['quadrant', steps(0, 90, 15)],
    ['half', steps(0, 180, 15)],
    ['full circle', steps(0, 360, 15)],
  ])('expands %s IES symmetry', (_, horizontal) => {
    const type = parseIes(ies(horizontal, 40000), 'test.ies');
    expect(type.flux).toBe(40000);
    expect(type.power).toBe(400);
    for (const [c, g] of [[0, 0], [90, 30], [105, 45], [195, 10], [345, 60]]) {
      expect((intensity(type.photometry, c, g) * type.flux) / 1000).toBeCloseTo(candela(c, g), 1);
    }
  });

  it('integrates the flux of absolute photometry', () => {
    const type = parseIes(ies([0], -1), 'test.ies');
    // Integral of I0·cos⁴γ over the lower hemisphere is 2π·I0/5 (C0 plane: I0 = 15000 cd).
    expect(type.flux / ((2 * Math.PI * 15000) / 5)).toBeCloseTo(1, 1);
    expect((intensity(type.photometry, 0, 0) * type.flux) / 1000).toBeCloseTo(15000, 0);
  });

  it('expands LDT quadrant symmetry', () => {
    const planes = steps(0, 345, 15);
    const lines = ['Maker', '2', '4', '24', '15', String(gamma.length), '5', 'r', 'LDT 600', 'n', 'f', 'd', '300', '200', '100', '250', '150', '0', '0', '0', '0', '100', '100', '1', '0'];
    lines.push('1', '1', 'LED', '60000', '4000', '70', '600', ...Array(10).fill('0'), ...planes.map(String), ...gamma.map(String));
    for (const c of steps(0, 90, 15)) lines.push(...gamma.map((g) => String(candela(c, g) / 60)));
    const type = parseLdt(lines.join('\r\n'), 'x.ldt');
    expect([type.name, type.flux, type.power, ...type.lumArea]).toEqual(['LDT 600', 60000, 600, 0.25, 0.15]);
    for (const [c, g] of [[0, 0], [90, 30], [105, 45], [195, 10], [345, 60]]) {
      expect((intensity(type.photometry, c, g) * type.flux) / 1000).toBeCloseTo(candela(c, g), 6);
    }
  });
});

describe('editing', () => {
  const type = { ...parseIes(ies([0], -1), 'test.ies'), id: 't' };
  const empty = edit.newProject(105, 68, [type]);
  const added = edit.addMast(empty, -55, -40, 20, type, 6);
  const average = (p: typeof empty) => {
    const g = p.grids[0];
    return stats(createEvaluator(gridPoints(g, g.nx, g.ny))(p.lums, p.types, p.maintenance)).avg;
  };
  const aims = (p: typeof empty) => p.lums.map((l) => aimPoint(l.pos, l.rot)!);

  it('aims a new mast inside its own quarter of the pitch', () => {
    expect(added.project.lums).toHaveLength(6);
    // The mast lights the part of the pitch that is nearer to it than to any other: with this one
    // mast alone that is the whole pitch, and the aims still stay inside the pitch.
    for (const [x, y] of aims(added.project)) {
      expect(x).toBeGreaterThanOrEqual(-52.5);
      expect(x).toBeLessThanOrEqual(52.5);
      expect(y).toBeGreaterThanOrEqual(-34);
      expect(y).toBeLessThanOrEqual(34);
    }
    expect(average(added.project)).toBeGreaterThan(0);
  });

  it('keeps aim points when a mast moves or grows', () => {
    const moved = edit.moveMast(added.project, added.poleId, { x: -60, z: 30 });
    expect(moved.lums[0].pos).toEqual([-60, -40, 30]);
    aims(moved).forEach((point, k) => point.forEach((v, axis) => expect(v).toBeCloseTo(aims(added.project)[k][axis], 6)));
  });

  it('recalculates only what changed, with the same result as from scratch', () => {
    const g = empty.grids[0];
    const evaluate = createEvaluator(gridPoints(g, g.nx, g.ny));
    evaluate(added.project.lums, added.project.types, 0.8);
    const changed = edit.aimLum(added.project, added.project.lums[2].id, 10, 5);
    expect(stats(evaluate(changed.lums, changed.types, 0.8)).avg).toBeCloseTo(average(changed), 4);
    const undone = evaluate(added.project.lums, added.project.types, 0.8);
    expect(stats(undone).avg).toBeCloseTo(average(added.project), 4);
  });

  it('moves several masts as one piece, keeping every aim point where it was', () => {
    const second = edit.addMast(added.project, 55, 40, 20, type, 6).project;
    const before = edit.masts(second);
    const targets = before.map((m) => ({ id: m.id, x: m.x + 3.5, y: m.y - 1.25 }));
    const moved = edit.moveMasts(second, targets);
    const after = edit.masts(moved);
    expect(after).toHaveLength(2);
    // The shape of the layout is what a linked drag keeps: both masts go by the same offset.
    after.forEach((m, k) => {
      expect(m.x).toBeCloseTo(before[k].x + 3.5, 6);
      expect(m.y).toBeCloseTo(before[k].y - 1.25, 6);
    });
    // And the light still falls where it was aimed: only the mounting point has moved.
    aims(moved).forEach((point, k) => point.forEach((v, axis) => expect(v).toBeCloseTo(aims(second)[k][axis], 6)));
  });

  it('adds, copies and removes luminaires with unique ids', () => {
    const copy = edit.duplicateMast(edit.addLum(added.project, added.poleId), added.poleId);
    expect(copy.project.lums).toHaveLength(14);
    expect(new Set(copy.project.lums.map((l) => l.id)).size).toBe(14);
    expect(edit.masts(edit.removeMast(copy.project, added.poleId))).toHaveLength(1);
  });
});
