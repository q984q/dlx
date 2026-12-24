import { describe, expect, it } from 'vitest';
import { enclosure, roomLight, roomSurfaces } from '../src/calc/indoor';
import { mainGrid, planeValues } from '../src/calc/planes';
import { TYPICAL } from '../src/design/library';
import { fitWalls } from '../src/design/walls';
import { newProject } from '../src/project/edit';
import { plainField } from '../src/project/frame';
import { placeOnWalls, wallShell, wallsOf, withWalls, withoutWalls } from '../src/project/court';

/** A school mini-football court: 40 × 20 m, fenced in. */
const court = () => {
  const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
  const base = newProject(40, 20, [type]);
  return { type, base, field: base.field ?? plainField(40, 20) };
};

describe('walls around a school court', () => {
  it('builds walls with the setback around the pitch', () => {
    const { base } = court();
    const shell = withWalls(base, { setback: 1.5, height: 4 }).shell!;
    expect(shell.length).toBeCloseTo(43, 6);
    expect(shell.width).toBeCloseTo(23, 6);
    expect(shell.height).toBe(4);
    expect(shell.roof).toBe('open');
    expect(shell.profile).toHaveLength(0);
    expect(wallsOf(withWalls(base))!.length).toBeCloseTo(43, 6);
    expect(withoutWalls(withWalls(base)).shell).toBeUndefined();
    expect(wallShell(newProject(10, 10, []), { roof: 'dome' })!.name).toBe('Купол');
  });

  it('hangs the floodlights on the walls and aims them across the pitch', () => {
    const { base, type } = court();
    const project = placeOnWalls(withWalls(base, { height: 5 }), { long: 4, short: 0, height: 5, type });
    // Four on each long wall, none on the short ones.
    expect(project.lums).toHaveLength(8);
    const shell = project.shell!;
    // All on the two long walls, inside them, at the mounting height.
    for (const lum of project.lums) {
      expect(Math.abs(Math.abs(lum.pos[1] - shell.center[1]) - (shell.width / 2 - 0.35))).toBeLessThan(1e-6);
      expect(lum.pos[2] - shell.ground).toBeCloseTo(5, 6);
      // The beam (opposite the local Z axis of the lamp) points into the court and downwards.
      const beam = lum.rot[2].map((v) => -v);
      expect(beam[2]).toBeLessThan(0);
      const inward = (shell.center[0] - lum.pos[0]) * beam[0] + (shell.center[1] - lum.pos[1]) * beam[1];
      expect(inward).toBeGreaterThan(0);
    }
    const withShorts = placeOnWalls(withWalls(base), { long: 3, short: 2, height: 4, type });
    expect(withShorts.lums).toHaveLength(10);
    expect(new Set(withShorts.lums.map((l) => Math.sign(l.pos[1] - shell.center[1]))).size).toBe(2);
  });

  it('counts the light the walls send back, and less of it when the top is open', () => {
    const { base, type } = court();
    const place = { long: 4, short: 0, height: 5, type };
    const open = placeOnWalls(withWalls(base, { height: 5, roof: 'open' }), place);
    const covered = placeOnWalls(withWalls(base, { height: 5, roof: 'flat' }), place);
    const glass = placeOnWalls(withWalls(base, { height: 5, roof: 'flat', glazing: 0.7 }), place);
    const openLight = roomLight(open, enclosure(open)!)!;
    const coveredLight = roomLight(covered, enclosure(covered)!)!;
    const glassLight = roomLight(glass, enclosure(glass)!)!;
    expect(openLight.indirect).toBeGreaterThan(0);
    // A lid keeps the light in, an open top lets it out, windows let it out through the walls.
    expect(coveredLight.indirect).toBeGreaterThan(openLight.indirect);
    expect(glassLight.indirect).toBeLessThan(coveredLight.indirect);
    expect(openLight.ceiling).toBe(0);
    expect(roomSurfaces(enclosure(open)!).filter((s) => s.kind === 'ceiling')).toHaveLength(0);
    expect(roomSurfaces(enclosure(covered)!).filter((s) => s.kind === 'ceiling')).toHaveLength(1);
  });

  it('picks a wall scheme for a school court and says honestly how even it is', () => {
    const { base, type } = court();
    const project = withWalls(base, { height: 6, roof: 'open' });
    const fit = fitWalls(project, { type, need: { avg: 200, u2: 0.5 }, maxLong: 10, maxShort: 2 })!;
    expect(fit).toBeDefined();
    const values = planeValues(fit.project, mainGrid(fit.project)!);
    expect(values.length).toBeGreaterThan(0);
    expect(fit.count).toBeGreaterThan(0);
    // The level is reached; the evenness is what it is. The grid now sits on the edges of the court
    // (EN 12193), and the corners under the fence are the darkest points, so «met» follows the
    // honest comparison instead of a cell-centre figure that never saw them (audit, finding 1).
    expect(fit.avg).toBeGreaterThanOrEqual(200);
    expect(fit.met).toBe(fit.u0 >= 0.5);
    expect(fit.u0).toBeGreaterThan(0.2);
    // Every lamp hangs on a wall, none stands on the grass.
    const shell = fit.project.shell!;
    for (const lum of fit.project.lums) expect(lum.pos[2] - shell.ground).toBeGreaterThan(1.9);
  });
});
