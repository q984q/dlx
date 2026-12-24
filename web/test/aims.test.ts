import { describe, expect, it } from 'vitest';
import { planeValues } from '../src/calc/planes';
import { stats } from '../src/calc/illuminance';
import { aimPoint } from '../src/calc/orientation';
import type { LumType } from '../src/model';
import { addMast, aimLum, masts, newProject, removeMast } from '../src/project/edit';

/** A narrow floodlight, as in the example on the start screen. */
const type: LumType = (() => {
  const gamma = Array.from({ length: 19 }, (_, k) => k * 5);
  return {
    id: 't',
    name: 'Прожектор',
    photometry: { c: [0], g: gamma, i: [gamma.map((g) => 4934 * Math.cos((g * Math.PI) / 180) ** 30)] },
    flux: 160000,
    power: 1200,
    lumArea: [0.5, 0.4],
    offset: 0.15,
    source: 'ies',
  };
})();

const targetsOf = (project: ReturnType<typeof newProject>, poleId: number) =>
  masts(project)
    .find((m) => m.id === poleId)!
    .lums.map((l) => aimPoint(l.pos, l.rot, 0)!);

describe('the share of the pitch is cut again when a mast is added', () => {
  it('moves the first mast off the whole field once a second one stands', () => {
    const one = addMast(newProject(105, 68, [type]), -55, 0, 30, type, 8).project;
    const first = targetsOf(one, 0);
    // Alone, the mast lights the whole pitch: its aim points run across both halves.
    expect(new Set(first.map((t) => Math.sign(Math.round(t[0])))).size).toBe(2);

    const two = addMast(one, 55, 0, 30, type, 8).project;
    // With a mast on the other side, each keeps to its own half.
    expect(targetsOf(two, 0).every((t) => t[0] < 0)).toBe(true);
    expect(targetsOf(two, 1).every((t) => t[0] > 0)).toBe(true);
  });

  it('turns four corner masts into four quarters, not four crossing floods', () => {
    let project = newProject(105, 68, [type]);
    for (const [x, y] of [[-55, -42], [55, -42], [-55, 42], [55, 42]]) {
      project = addMast(project, x, y, 30, type, 12).project;
    }
    const values = planeValues(project, project.grids[0]);
    const s = stats(values);
    // The old order of work left one corner at a tenth of the average; quarters keep it above a fifth.
    // The grid is measured on its edges now (EN 12193 §3.3), so the corners of the pitch are in it and
    // the figure is lower than the cell-centre one it replaces — that is the point of the fix.
    expect(s.min / s.avg).toBeGreaterThan(0.2);
  });

  it('leaves a lamp aimed by hand where it was pointed', () => {
    let project = addMast(newProject(105, 68, [type]), -55, 0, 30, type, 8).project;
    // The user drags one beam to the far corner.
    project = aimLum(project, project.lums[0].id, 52, 33);
    const before = aimPoint(project.lums[0].pos, project.lums[0].rot, 0)!;
    project = addMast(project, 55, 0, 30, type, 8).project;
    const after = aimPoint(project.lums[0].pos, project.lums[0].rot, 0)!;
    expect(after[0]).toBeCloseTo(before[0], 6);
    expect(after[1]).toBeCloseTo(before[1], 6);
  });

  it('hands the whole field back to the last mast when the other is removed', () => {
    let project = addMast(newProject(105, 68, [type]), -55, 0, 30, type, 8).project;
    project = addMast(project, 55, 0, 30, type, 8).project;
    const alone = removeMast(project, 1);
    // One mast left: its beams reach across both halves again instead of the half it kept.
    expect(new Set(targetsOf(alone, 0).map((t) => Math.sign(Math.round(t[0])))).size).toBe(2);
  });
});
