import { describe, expect, it } from 'vitest';
import { aimPoint } from '../src/calc/orientation';
import { TYPICAL } from '../src/design/library';
import type { Project } from '../src/model';
import { addMast, groundHeight, masts, newProject, spreadAims } from '../src/project/edit';
import {
  aimAll,
  aimGroup,
  attachToMast,
  clearGroups,
  detachLums,
  groupsOf,
  idsOf,
  layoutGroup,
  splitByCount,
  splitByMast,
  splitByRow,
  splitBySide,
} from '../src/project/groups';
import { DEFAULT_ROOM } from '../src/calc/indoor';
import { placeLuminaires, roomProject } from '../src/project/room';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];

/** A 105 × 68 pitch with four corner masts of six floodlights each. */
function fourMasts(): Project {
  let project = newProject(105, 68, [type]);
  for (const [x, y] of [
    [-60, -40],
    [60, -40],
    [60, 40],
    [-60, 40],
  ]) {
    project = addMast(project, x, y, 25, type, 6).project;
  }
  return project;
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('groups of luminaires', () => {
  it('splits the scheme one group per mast and keeps every lamp in exactly one group', () => {
    const project = splitByMast(fourMasts());
    const groups = groupsOf(project);
    expect(groups).toHaveLength(4);
    expect(groups.map((g) => g.lums.length)).toEqual([6, 6, 6, 6]);
    expect(groups[0].name).toBe('Мачта М1');
    // Colours differ, so the plan can tell the parts apart.
    expect(new Set(groups.map((g) => g.color)).size).toBe(4);
    // Every lamp belongs to a group (and only one: the field is a single id).
    expect(project.lums.every((l) => !!l.group)).toBe(true);
    expect(idsOf(project, groups[1].id)).toHaveLength(6);
    expect(idsOf(project)).toHaveLength(24);
  });

  it('splits by sector and by packets, and forgets the groups when asked', () => {
    const sectors = splitBySide(fourMasts());
    const made = groupsOf(sectors);
    expect(made).toHaveLength(4);
    // Corner masts fall one to a sector.
    expect(made.every((g) => g.lums.length === 6)).toBe(true);

    const packets = splitByCount(fourMasts(), 4);
    const packetsMade = groupsOf(packets);
    expect(packetsMade).toHaveLength(6);
    expect(packetsMade.map((g) => g.lums.length)).toEqual([4, 4, 4, 4, 4, 4]);

    const bare = clearGroups(packets);
    expect(groupsOf(bare)).toHaveLength(0);
    expect(bare.groups).toHaveLength(0);
    expect(bare.lums.every((l) => l.group === undefined)).toBe(true);
  });

  it('splits ceiling lamps by row in a room', () => {
    const room = { ...DEFAULT_ROOM, length: 24, width: 12, height: 6 };
    const project = placeLuminaires(roomProject(room, [type]), room, { cols: 4, rows: 3, height: 5.9, type });
    const groups = groupsOf(splitByRow(project));
    expect(groups).toHaveLength(3);
    expect(groups.map((g) => g.name)).toEqual(['Ряд 1', 'Ряд 2', 'Ряд 3']);
    expect(groups.map((g) => g.lums.length)).toEqual([4, 4, 4]);
    // A row is a row: its lamps share a Y.
    for (const g of groups) expect(new Set(g.lums.map((l) => l.pos[1])).size).toBe(1);
  });
});

describe('mounting a group on a mast', () => {
  it('hangs the lamps in a ring around the mast head and keeps their aim points', () => {
    const base = splitByCount(fourMasts(), 4);
    // Move the first four lamps away from their masts: they are a loose group of their own.
    const loose = detachLums(base, idsOf(base, 'g1'));
    // Four lamps leave their mast, so four points of their own are added.
    expect(masts(loose)).toHaveLength(8);
    const target = masts(base)[0];
    const before = loose.lums.filter((l) => l.group === 'g1').map((l) => aimPoint(l.pos, l.rot, groundHeight(loose)));
    const hung = attachToMast(loose, idsOf(loose, 'g1'), target.id, 1.5);
    const mine = hung.lums.filter((l) => l.group === 'g1');
    expect(mine).toHaveLength(4);
    expect(new Set(mine.map((l) => l.poleId))).toEqual(new Set([target.id]));
    const pole = masts(hung).find((m) => m.id === target.id)!;
    expect(pole.lums).toHaveLength(6);
    for (const l of mine) {
      // On the ring of the given radius, at the height of the mast head.
      expect(Math.hypot(l.pos[0] - pole.x, l.pos[1] - pole.y)).toBeCloseTo(1.5, 6);
      expect(l.pos[2]).toBeCloseTo(25, 6);
    }
    // The beams still land where they landed: mounting the lamp did not move the light.
    mine.forEach((l, k) => {
      const now = aimPoint(l.pos, l.rot, groundHeight(hung))!;
      if (!before[k]) return;
      expect(now[0]).toBeCloseTo(before[k]![0], 4);
      expect(now[1]).toBeCloseTo(before[k]![1], 4);
    });
  });

  it('detaches lamps into mounting points of their own', () => {
    const project = splitByMast(fourMasts());
    const loose = detachLums(project, idsOf(project, 'g2'));
    expect(masts(loose)).toHaveLength(4 + 5);
    // Each of the six lamps now hangs on a point of its own, alone.
    const poles = loose.lums.filter((l) => l.group === 'g2').map((l) => l.poleId);
    expect(new Set(poles).size).toBe(6);
    expect(masts(loose).filter((m) => poles.includes(m.id)).every((m) => m.lums.length === 1)).toBe(true);
  });
});

describe('laying a group out', () => {
  it('puts the lamps in a row along the length, evenly spaced', () => {
    const project = splitByCount(fourMasts(), 4);
    const laid = layoutGroup(project, 'g1', 'line', { axis: 'long', step: 5 });
    const lums = laid.lums.filter((l) => l.group === 'g1');
    // One row: all the same Y, four X's five metres apart.
    expect(new Set(lums.map((l) => +l.pos[1].toFixed(6))).size).toBe(1);
    const xs = lums.map((l) => l.pos[0]).sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeCloseTo(5, 6);
    // Around the centre of the figure: a row is not pushed to one side.
    expect(mean(xs)).toBeCloseTo(mean(project.lums.filter((l) => l.group === 'g1').map((l) => l.pos[0])), 4);
  });

  it('puts them in a ring of the given radius, and in an arc shorter than a full turn', () => {
    const project = splitByCount(fourMasts(), 4);
    const ring = layoutGroup(project, 'g1', 'circle', { radius: 8 });
    const lums = ring.lums.filter((l) => l.group === 'g1');
    const cx = mean(lums.map((l) => l.pos[0]));
    const cy = mean(lums.map((l) => l.pos[1]));
    for (const l of lums) expect(Math.hypot(l.pos[0] - cx, l.pos[1] - cy)).toBeCloseTo(8, 5);
    // The centre of the ring is where the group stood: the lamps are not dragged across the pitch.
    const before = project.lums.filter((l) => l.group === 'g1');
    expect(cx).toBeCloseTo(mean(before.map((l) => l.pos[0])), 4);
    expect(cy).toBeCloseTo(mean(before.map((l) => l.pos[1])), 4);

    const arc = layoutGroup(project, 'g1', 'arc', { radius: 6, degrees: 90 });
    const onArc = arc.lums.filter((l) => l.group === 'g1').map((l) => (Math.atan2(l.pos[1] - cy, l.pos[0] - cx) * 180) / Math.PI);
    const spread = Math.max(...onArc) - Math.min(...onArc);
    expect(spread).toBeLessThanOrEqual(90.001);
    expect(spread).toBeGreaterThan(60);
  });

  it('draws the figure of a bunch of lamps at the size of its mast, not of the pitch', () => {
    const project = splitByMast(fourMasts());
    const ring = layoutGroup(project, 'g1', 'circle');
    const lums = ring.lums.filter((l) => l.group === 'g1');
    const centre = { x: -60, y: -40 };
    for (const l of lums) {
      const r = Math.hypot(l.pos[0] - centre.x, l.pos[1] - centre.y);
      expect(r).toBeLessThan(2);
      expect(r).toBeGreaterThan(0.2);
    }
    // And the mast keeps its lamps: a ring on the head is still one mast.
    expect(masts(ring)).toHaveLength(4);
  });

  it('lays a ring around the lit area itself when asked', () => {
    const project = splitByCount(fourMasts(), 4);
    const area = project.field!;
    const ring = layoutGroup(project, 'g1', 'circle', { center: [area.center[0], area.center[1]] });
    const lums = ring.lums.filter((l) => l.group === 'g1');
    // All four on one circle around the centre of the pitch, wider than the pitch is long:
    // a ring laid around the area is where the masts stand, outside the grass.
    const radii = lums.map((l) => Math.hypot(l.pos[0], l.pos[1]));
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(1e-6);
    expect(radii[0]).toBeCloseTo(area.width * 0.6, 6);
    expect(radii[0]).toBeGreaterThan(area.width / 2);
  });

  it('lays a grid with the given number of columns and re-aims it on its own share', () => {
    const project = splitByCount(fourMasts(), 4);
    const grid = layoutGroup(project, 'g1', 'grid', { cols: 2 });
    const lums = grid.lums.filter((l) => l.group === 'g1');
    const xs = new Set(lums.map((l) => +l.pos[0].toFixed(6)));
    expect(xs.size).toBe(2);
    expect(new Set(lums.map((l) => +l.pos[1].toFixed(6))).size).toBe(2);

    // Auto-aiming keeps every beam on the pitch and gives each lamp of the group its own point.
    const aimed = aimAll(grid);
    const targets = aimed.lums.map((l) => aimPoint(l.pos, l.rot, groundHeight(aimed)));
    expect(targets.every((t) => !!t)).toBe(true);
    const inside = targets.filter((t) => Math.abs(t![0]) <= 52.5 + 1e-6 && Math.abs(t![1]) <= 34 + 1e-6);
    expect(inside).toHaveLength(targets.length);
  });

  it('keeps a mast when its lamps travel together and takes a lamp off it otherwise', () => {
    const project = splitByMast(fourMasts());
    // A whole mast moves as one: the pole stays a pole.
    const row = layoutGroup(project, 'g1', 'line', { step: 2 });
    expect(masts(row)).toHaveLength(4);
    // Half a mast moves: those lamps get mounting points of their own.
    const half = splitByCount(project, 3);
    const moved = layoutGroup(half, 'g1', 'line', { step: 2 });
    // The three lamps that left a shared mast stand alone now; the other masts are untouched.
    const alone = masts(moved).filter((m) => m.lums.length === 1 && m.lums[0].group === 'g1');
    expect(alone).toHaveLength(3);
  });
});

describe('automatic aiming', () => {
  it('spreads the aims of four corner masts over a quarter each, as the per-mast rule does', () => {
    const project = fourMasts();
    const auto = aimAll(project);
    // The global auto-aim is the per-mast spread applied to every mast at once.
    let one = project;
    for (const m of masts(project)) one = spreadAims(one, m.id);
    auto.lums.forEach((l) => {
      const other = one.lums.find((x) => x.id === l.id)!;
      const a = aimPoint(l.pos, l.rot, 0)!;
      const b = aimPoint(other.pos, other.rot, 0)!;
      expect(a[0]).toBeCloseTo(b[0], 4);
      expect(a[1]).toBeCloseTo(b[1], 4);
    });
    // And each mast aims into the quadrant in front of it, not over the whole pitch.
    for (const m of masts(auto)) {
      const xs = m.lums.map((l) => aimPoint(l.pos, l.rot, 0)![0]);
      expect(Math.sign(mean(xs))).toBe(Math.sign(m.x));
    }
  });

  it('aims one group only, leaving the rest of the beams alone', () => {
    const project = splitByCount(fourMasts(), 4);
    const aimed = aimGroup(project, 'g1');
    for (const l of project.lums.filter((x) => x.group !== 'g1')) {
      const now = aimed.lums.find((x) => x.id === l.id)!;
      expect(now.rot).toEqual(l.rot);
    }
    const aims = aimed.lums.filter((l) => l.group === 'g1').map((l) => aimPoint(l.pos, l.rot, 0)!);
    expect(aims.every((a) => Math.abs(a[0]) <= 52.5 + 1e-6 && Math.abs(a[1]) <= 34 + 1e-6)).toBe(true);
    // Each lamp of the group gets its own aim point, not the same one four times.
    const keys = new Set(aims.map((a) => `${a[0].toFixed(2)}:${a[1].toFixed(2)}`));
    expect(keys.size).toBe(4);
  });
});
