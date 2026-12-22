import { describe, expect, it } from 'vitest';
import { blockerFor } from '../src/calc/occlusion';
import { layouts, type Layout } from '../src/design/layouts';
import { newProject } from '../src/project/edit';
import type { Side } from '../src/model';
import {
  DEFAULT_STAND_FORM,
  sightLine,
  worstSight,
  formFrom,
  makeStands,
  presetOf,
  standHeight,
  standRoof,
  standsFrom,
  withHeight,
  withRows,
  withSideHeight,
  type StandForm,
} from '../src/project/stands';

const north: StandForm = { ...DEFAULT_STAND_FORM, sides: ['north'] as Side[] };
const head = (list: Layout[], id: Layout['id']) => Math.max(...list.find((l) => l.id === id)!.masts.map((m) => m.h));

describe('grandstand form', () => {
  it('turns into stands with the stated height, depth, gap and canopy', () => {
    const [stand] = standsFrom(north, 105, 68);
    expect(stand.side).toBe('north');
    expect(stand.rows).toBe(8);
    expect(stand.front + stand.rows * stand.rise).toBeCloseTo(standHeight(north), 6);
    // 8 rows of 0.45 m above a 0.8 m barrier.
    expect(standHeight(north)).toBeCloseTo(4.4, 6);
    expect(stand.length).toBe(95);
    expect(stand.distance).toBe(6);
    expect(stand.roof).toBeCloseTo(7, 6);
    expect(standsFrom({ ...north, canopy: null }, 105, 68)[0].roof).toBeUndefined();
  });

  it('sets the height by changing the rise of a row', () => {
    const tall = withHeight(north, 10);
    expect(standHeight(tall)).toBeCloseTo(10, 6);
    expect(tall.rows).toBe(north.rows);
    expect(standRoof(tall)).toBeCloseTo(12.6, 6);
    // A stand that cannot be that tall in eight rows gains rows instead of losing the height.
    const taller = withHeight(north, 12);
    expect(standHeight(taller)).toBeCloseTo(12, 1);
    expect(taller.rows).toBe(25);
    expect(taller.rise).toBeCloseTo(0.45, 2);
    // Out of range: the lowest stand is a single 0.2 m row, the tallest 30 m.
    expect(standHeight(withHeight(north, 0.2))).toBeCloseTo(1, 6);
    expect(standHeight(withHeight(north, 40))).toBeCloseTo(30, 1);
  });

  it('reads the project’s stands back, so the editor shows what is there', () => {
    const stands = makeStands('two', 105, 68, 6, false);
    expect(presetOf(stands)).toBe('two');
    expect(formFrom(stands, 105, 68)).toEqual({
      sides: ['north', 'south'],
      rows: 6,
      rise: 0.45,
      rowDepth: 0.8,
      front: 0.8,
      distance: 6,
      cover: 0.9,
      canopy: null,
    });
    expect(formFrom(undefined)).toBeUndefined();
  });

  it('gives one side a height of its own', () => {
    const form = withSideHeight({ ...DEFAULT_STAND_FORM }, 'north', 9);
    const [north, south] = standsFrom(form, 105, 68);
    expect(north.front + north.rows * north.rise).toBeCloseTo(9, 1);
    expect(south.front + south.rows * south.rise).toBeCloseTo(standHeight(DEFAULT_STAND_FORM), 6);
    expect(north.roof).toBeCloseTo(11.6, 1);
    expect(formFrom([north, south], 105, 68)!.heights).toEqual({ north: 9, south: 4.4 });
    // With heights pinned on both sides, the shared rows grow so that the taller side keeps its
    // height and every row stays believable.
    const pinned = { ...DEFAULT_STAND_FORM, heights: { north: 4.4, south: 4.4 } };
    const tall = withSideHeight(pinned, 'north', 18);
    expect(tall.rows).toBe(15);
    const [n, south2] = standsFrom(tall, 105, 68);
    expect(n.front + n.rows * n.rise).toBeCloseTo(18, 1);
    expect(south2.front + south2.rows * south2.rise).toBeCloseTo(4.4, 6);
    // Rows never squeeze a stand below 0.2 m per row.
    expect(withRows(tall, 40).rows).toBe(18);
  });

  it('raises the masts that stand behind a taller canopy', () => {
    const masts = (canopy: number) => layouts(105, 68, standsFrom({ ...north, canopy }, 105, 68));
    // Up to ~10 m the 25° rule sets the height; a high canopy then wins.
    expect(head(masts(2.6), 's4')).toBe(23);
    expect(head(masts(25), 's4')).toBeGreaterThan(head(masts(2.6), 's4'));
    // A stand further from the pitch pushes the masts further out and higher.
    const near = standsFrom({ ...north, distance: 2 }, 105, 68);
    const far = standsFrom({ ...north, distance: 20 }, 105, 68);
    const reach = (s: ReturnType<typeof standsFrom>) => Math.max(...layouts(105, 68, s)[0].masts.map((m) => Math.abs(m.v)));
    expect(reach(far)).toBeGreaterThan(reach(near));
  });
});

describe('sight lines', () => {
  const north: StandForm = { ...DEFAULT_STAND_FORM, sides: ['north'] as Side[] };

  it('clears the head in front when the rows rise like usual', () => {
    const sight = sightLine(north, 'north');
    expect(sight.ok).toBe(true);
    expect(sight.c).toBeGreaterThan(0.06);
    // The back rows see the pitch at the shallowest angle.
    expect(sight.row).toBe(8);
  });

  it('is blocked by a flat stand and says how much rise is needed', () => {
    const flat = withHeight(north, north.front + north.rows * 0.2);
    const sight = sightLine(flat, 'north');
    expect(sight.ok).toBe(false);
    expect(sight.c).toBeLessThan(0);
    // Leaning the rows to the suggested rise does give the clearance.
    const fixed = { ...flat, rise: sight.needRise, heights: undefined, rows: flat.rows };
    expect(sightLine(fixed, 'north').c).toBeGreaterThanOrEqual(0.06 - 1e-9);
  });

  it('reports the worst side of a stand with different heights', () => {
    const form = { ...DEFAULT_STAND_FORM, heights: { north: 12, south: 4.4 } };
    const worst = worstSight(form)!;
    expect(['north', 'south']).toContain(worst.side);
    expect(worst.c).toBeLessThanOrEqual(sightLine(form, 'north').c);
  });
});

describe('blocks from the drawing', () => {
  const field = newProject(105, 68, []).field;

  it('shade the ground behind them and nothing above them', () => {
    const hall = { x: 0, y: 45, angle: 0, w: 60, d: 10, h: 8 };
    const blocked = blockerFor(field, undefined, [hall])!;
    expect(blocked(0, 60, 4, 0, 40, 4)).toBe(true);
    expect(blocked(0, 60, 20, 0, 40, 20)).toBe(false);
    expect(blocked(0, -60, 4, 0, -40, 4)).toBe(false);
    // A height of zero is no block at all.
    expect(blockerFor(field, undefined, [{ ...hall, h: 0 }])).toBeUndefined();
    expect(blockerFor(field, undefined, [])).toBeUndefined();
  });

  it('turn with the box they describe', () => {
    const turned = { x: 0, y: 45, angle: Math.PI / 2, w: 60, d: 10, h: 8 };
    const blocked = blockerFor(field, undefined, [turned])!;
    // Turned a quarter: 10 m wide across the touchline, 60 m deep behind it.
    expect(blocked(-8, 60, 3, -8, 40, 3)).toBe(false);
    expect(blocked(0, 70, 3, 0, 20, 3)).toBe(true);
  });
});
