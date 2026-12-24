/**
 * How the light is mounted, not just how much of it: the arrangement of the masts for each sport,
 * the geometry that keeps the lamps out of people's eyes, mirroring a finished scheme, masts behind
 * stands, and floodlights on a fence along chosen sides.
 */
import { describe, expect, it } from 'vitest';
import { elevationTo, glareVerdict, mastSpots, placeMasts } from '../src/design/mounting';
import { buildTemplate, templateById } from '../src/design/templates';
import { aimPoint, orientationOf } from '../src/calc/orientation';
import { masts, mastsBelowRoof, mirrorAims, mirrorLayout } from '../src/project/edit';
import { placeOnWalls, wallShell, withWalls } from '../src/project/court';
import { TYPICAL } from '../src/design/library';

const club = () => buildTemplate(templateById('football-club')!);

describe('mounting', () => {
  it('puts the masts where the scheme says, outside the free zone', () => {
    const corners = mastSpots({ length: 105, width: 68, runoff: 8.5, scheme: 'corners' });
    expect(corners).toHaveLength(4);
    expect(corners.map((p) => [p.x, p.y])).toEqual([
      [-61, -42.5],
      [61, -42.5],
      [61, 42.5],
      [-61, 42.5],
    ]);
    // Side masts sit on the touchlines, a quarter and three quarters of the length.
    const sides = mastSpots({ length: 105, width: 68, runoff: 5, scheme: 'sides' });
    expect(sides.every((p) => Math.abs(p.y) === 39 && Math.abs(p.x) === 26.25)).toBe(true);
    // A running track gets a ring: two behind the ends, four beside the curves.
    const ring = mastSpots({ length: 176.9, width: 92.5, runoff: 2, scheme: 'perimeter' });
    expect(ring).toHaveLength(6);
    expect(ring.filter((p) => p.y === 0)).toHaveLength(2);
  });

  it('reads the glare geometry the way the trade does', () => {
    // 25° from the centre spot: a 25 m mast 50 m away is just on the line.
    expect(elevationTo(25, 50)).toBeCloseTo(26.6, 1);
    expect(glareVerdict(30).ok).toBe(true);
    expect(glareVerdict(22).ok).toBe(true);
    expect(glareVerdict(12).ok).toBe(false);
    expect(glareVerdict(12).text).toContain('низко');
  });

  it('moves a mast out behind a stand and lifts it over the canopy', () => {
    const stands = [{ side: 'north' as const, distance: 6, length: 95, rows: 12, rowDepth: 0.8, rise: 0.3, front: 1, roof: 7.2 }];
    const size = { length: 105, width: 68 };
    const inFront = placeMasts([{ x: 26, y: 39 }], stands, size, 25);
    expect(inFront[0].behind).toBeUndefined();
    expect(inFront[0].y).toBe(39);
    const forced = placeMasts([{ x: 26, y: 39 }], stands, size, 25, true);
    expect(forced[0].behind?.side).toBe('north');
    expect(forced[0].y).toBeGreaterThan(34 + 9.6);
    expect(forced[0].z).toBeGreaterThan(7.2);
    // A mast that is already higher than the canopy keeps its height.
    const tall = placeMasts([{ x: 26, y: 39 }], stands, size, 30, true);
    expect(tall[0].z).toBe(30);
    expect(tall[0].raised).toBe(false);
  });
});

describe('mirroring', () => {
  it('copies every mast to the other half with its aims mirrored', () => {
    const project = club();
    const before = masts(project).map((m) => ({ x: m.x, y: m.y, n: m.lums.length }));
    const mirrored = mirrorLayout(project, 'halfway');
    const after = masts(mirrored);
    expect(after).toHaveLength(before.length * 2);
    for (const was of before) {
      const copy = after.find((m) => Math.abs(m.x + was.x) < 0.01 && Math.abs(m.y - was.y) < 0.01);
      expect(copy, `копия мачты ${was.x}, ${was.y}`).toBeDefined();
      expect(copy!.lums).toHaveLength(was.n);
    }
    // An aim point moves to the other half, not to the same place.
    const source = masts(project)[0];
    const twin = after.find((m) => Math.abs(m.x + source.x) < 0.01 && Math.abs(m.y - source.y) < 0.01)!;
    const aimOf = (l: (typeof source.lums)[number]) => aimPoint(l.pos, l.rot, 0)!;
    const a = aimOf(source.lums[0]);
    const b = aimOf(twin.lums[0]);
    expect(Math.sign(a[0])).toBe(-Math.sign(b[0]));
  });

  it('mirrors the aims of one mast without copying it', () => {
    const project = club();
    const mast = masts(project)[0];
    const turned = mirrorAims(project, mast.id, 'touchline');
    expect(masts(turned)).toHaveLength(masts(project).length);
    const was = aimPoint(mast.lums[0].pos, mast.lums[0].rot, 0)!;
    const now = masts(turned).find((m) => m.id === mast.id)!;
    const aim = aimPoint(now.lums[0].pos, now.lums[0].rot, 0)!;
    expect(aim[0]).toBeCloseTo(was[0], 1);
    expect(aim[1]).toBeCloseTo(-was[1], 1);
  });
});

describe('masts and stands', () => {
  it('says when a stand hides a mast that stands behind it', () => {
    // Built with the masts behind the stands, all of them stand above the canopy: nothing is hidden.
    const behind = buildTemplate(templateById('football-club')!, undefined, { behindStands: true });
    expect(mastsBelowRoof(behind)).toEqual([]);
    // A mast lowered below the canopy is reported, with the height it has to clear.
    const lowered = { ...behind, lums: behind.lums.map((l) => ({ ...l, pos: [l.pos[0], l.pos[1], 5] as [number, number, number] })) };
    const hidden = mastsBelowRoof(lowered);
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden[0].top).toBeCloseTo(7.2, 1);
  });
});

describe('floodlights on a fence', () => {
  const court = () => {
    let project = buildTemplate(templateById('futsal-40x20')!);
    project = { ...project, lums: [] };
    return withWalls(project, { height: 6, setback: 1.5 });
  };

  it('puts them on the sides that were asked for', () => {
    const project = court();
    const wall = wallShell(project, { height: 6, setback: 1.5 })!;
    const type = TYPICAL[0];
    // Only the long sides: every lamp on a touchline fence, none behind the goals.
    const long = placeOnWalls(project, { long: 4, short: 0, height: 6, type });
    expect(long.lums).toHaveLength(8);
    expect(long.lums.every((l) => Math.abs(l.pos[1]) > wall.width / 2 - 2)).toBe(true);
    // Only behind the goals.
    const short = placeOnWalls(project, { long: 0, short: 3, height: 6, type });
    expect(short.lums).toHaveLength(6);
    expect(short.lums.every((l) => Math.abs(l.pos[1]) < wall.width / 2 - 2)).toBe(true);
    // Round the whole perimeter.
    const all = placeOnWalls(project, { long: 4, short: 3, height: 6, type });
    expect(all.lums).toHaveLength(14);
    // All of them hang on the fence, not on masts.
    for (const lum of all.lums) expect(lum.pos[2]).toBeCloseTo(wall.ground + 6, 6);
    // Every lamp looks down at the pitch, not up into the sky.
    for (const lum of all.lums) expect(orientationOf(lum.rot).tilt).toBeLessThanOrEqual(90);
  });
});
