/** Grandstand presets and checks. */
import { standRect } from '../calc/occlusion';
import type { Project, Side, Stand } from '../model';
import { fieldOf, pitchFrame } from './frame';
import { masts } from './edit';

const round1 = (v: number) => Math.round(v * 10) / 10;
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const alongTouchlineOf = (side: Side) => side === 'north' || side === 'south';

export type StandsPreset = 'none' | 'one' | 'two' | 'four';

export const STAND_PRESETS: [StandsPreset, string][] = [
  ['none', 'Нет'],
  ['one', 'Одна'],
  ['two', 'Две'],
  ['four', 'Вокруг'],
];

export const SIDES: Record<StandsPreset, Side[]> = {
  none: [],
  one: ['north'],
  two: ['north', 'south'],
  four: ['north', 'south', 'east', 'west'],
};

/** The shape of one grandstand, shared by the sides it stands on. */
export interface StandForm {
  sides: Side[];
  rows: number;
  /** Rise of one row, m. */
  rise: number;
  /** Depth of one row, m. */
  rowDepth: number;
  /** Height of the first row above the ground, m. */
  front: number;
  /** Gap from the pitch line to the first row, m. */
  distance: number;
  /** Share of the side the stand covers, 0.3–1. */
  cover: number;
  /** Height of the canopy above the top row, m; `null` — no canopy. */
  canopy: number | null;
  /** Height of the stand on a side, m, when the sides differ (a main stand, say). */
  heights?: Partial<Record<Side, number>>;
  /** Length of the stand on a side, m, when the sides differ. */
  lengths?: Partial<Record<Side, number>>;
}

export const DEFAULT_STAND_FORM: StandForm = {
  sides: ['north', 'south'],
  rows: 8,
  rise: 0.45,
  rowDepth: 0.8,
  front: 0.8,
  distance: 6,
  cover: 0.9,
  canopy: 2.6,
};

export const SIDE_NAMES: Record<Side, string> = {
  north: 'Северная, длинная',
  south: 'Южная, длинная',
  east: 'Восточная, за воротами',
  west: 'Западная, за воротами',
};

/** Top row above the ground, m. */
export const standHeight = (f: StandForm) => f.front + f.rows * f.rise;
/** From the first row to the back row, m. */
export const standDepthOf = (f: StandForm) => f.rows * f.rowDepth;
/** Underside of the canopy above the ground, m; absent without one. */
export const standRoof = (f: StandForm) => (f.canopy === null ? undefined : round1(standHeight(f) + f.canopy));

/** The same stand with another height: rows keep their number while the rise stays believable. */
export function withHeight(f: StandForm, height: number): StandForm {
  const top = Math.min(30, Math.max(f.front + 0.2, height));
  const want = top - f.front;
  const rise = want / f.rows;
  if (rise >= 0.2 && rise <= 1.2) return withRows({ ...f, rise: round3(rise) }, f.rows);
  // Too steep or too flat for the rows it has: pick the number of rows that goes with the height.
  const rows = fitRows(f, [top], want / 0.45);
  return withRows({ ...f, rows, rise: round3(want / rows) }, rows);
}

/** Height of the stand on one side: its own, or the shared one. */
export const heightOn = (f: StandForm, side: Side) => f.heights?.[side] ?? standHeight(f);

/** The tallest of the stands, m. */
export const maxTop = (f: StandForm) => Math.max(...(f.sides.length ? f.sides.map((side) => heightOn(f, side)) : [standHeight(f)]));

/** Underside of the highest canopy above the ground, m; absent without one. */
export const maxRoof = (f: StandForm) => (f.canopy === null ? undefined : round1(maxTop(f) + f.canopy));

/**
 * Rows between 0.2 and 1.2 m of rise for every side that has a height: the shared rows have to
 * serve them all.
 */
export function withRows(f: StandForm, rows: number): StandForm {
  const want = Math.max(1, Math.min(40, Math.round(rows)));
  // With one height for every side, more rows make a taller stand: nothing to fit.
  if (!f.heights) return { ...f, rows: want };
  // With heights of their own, the rows must still let every side stand.
  return { ...f, rows: fitRows(f, f.sides.map((side) => heightOn(f, side)), want) };
}

/** Rows that keep every given height between 0.2 and 1.2 m of rise. */
function fitRows(f: StandForm, tops: number[], rows: number): number {
  const lo = Math.max(1, ...tops.map((h) => Math.ceil((h - f.front) / 1.2 - 1e-9)));
  const hi = Math.min(40, ...tops.map((h) => Math.floor((h - f.front) / 0.2 + 1e-9)));
  return Math.max(lo, Math.min(Math.max(lo, hi), Math.max(1, Math.min(40, Math.round(rows)))));
}

/** The form with a height of its own for one side, and rows that still let every side stand. */
export function withSideHeight(f: StandForm, side: Side, height: number): StandForm {
  // Every side keeps the height it has now: growing the rows for the tall side must not lift the rest.
  const others: Partial<Record<Side, number>> = {};
  for (const s of f.sides) others[s] = round1(heightOn(f, s));
  others[side] = Math.min(30, Math.max(f.front + 0.2, height));
  return withRows({ ...f, heights: others }, f.rows);
}

/** Length of the side a stand covers, m. */
const sideLength = (side: Side, length: number, width: number) => (alongTouchlineOf(side) ? length : width);

/** How long the stand on this side is, m: its own length or the shared share of the side. */
export const lengthOn = (f: StandForm, side: Side, length: number, width: number) =>
  Math.min(Math.round(sideLength(side, length, width)), Math.max(5, Math.round(f.lengths?.[side] ?? sideLength(side, length, width) * f.cover)));

/** The form with a length of its own for one side. */
export function withSideLength(f: StandForm, side: Side, value: number, length: number, width: number): StandForm {
  const map: Partial<Record<Side, number>> = {};
  for (const s of f.sides) map[s] = lengthOn(f, s, length, width);
  map[side] = Math.min(Math.round(sideLength(side, length, width)), Math.max(5, Math.round(value)));
  return { ...f, lengths: map };
}

export function standsFrom(form: StandForm, length: number, width: number): Stand[] {
  const full = length >= 60;
  return form.sides.map((side) => {
    const top = heightOn(form, side);
    return {
      side,
      distance: round1(form.distance ?? (alongTouchlineOf(side) ? (full ? 6 : 2) : full ? 7.5 : 3)),
      length: lengthOn(form, side, length, width),
      rows: form.rows,
      rowDepth: form.rowDepth,
      // The rise carries the height: a side with a height of its own leans its rows more or less.
      rise: form.rows ? round3(Math.max(0.05, (top - form.front) / form.rows)) : form.rise,
      front: form.front,
      roof: form.canopy === null ? undefined : round1(top + form.canopy),
    };
  });
}

/** Reads existing stands back into the form, taking the first stand as the sample. */
export function formFrom(stands: Stand[] | undefined, length?: number, width?: number): StandForm | undefined {
  if (!stands?.length) return undefined;
  const first = stands[0];
  const top = first.front + first.rows * first.rise;
  const side = length && width ? sideLength(first.side, length, width) : 0;
  const same = stands.every((s) => Math.abs(s.front + s.rows * s.rise - top) < 0.01);
  const heights: Partial<Record<Side, number>> = {};
  if (!same) for (const s of stands) heights[s.side] = round1(s.front + s.rows * s.rise);
  return {
    sides: stands.map((s) => s.side),
    rows: first.rows,
    rise: first.rise,
    rowDepth: first.rowDepth,
    front: first.front,
    distance: first.distance,
    cover: side ? Math.min(1, Math.max(0.3, Math.round((first.length / side) * 100) / 100)) : 0.9,
    canopy: first.roof === undefined ? null : Math.max(0.5, round1(first.roof - top)),
    ...(same ? {} : { heights }),
    ...(stands.every((s) => s.length === first.length) ? {} : { lengths: Object.fromEntries(stands.map((s) => [s.side, s.length])) }),
  };
}

/** The preset that has the same sides as these stands, if any. */
export function presetOf(stands: Stand[] | undefined): StandsPreset | undefined {
  const sides = new Set((stands ?? []).map((s) => s.side));
  return STAND_PRESETS.map(([id]) => id).find((id) => SIDES[id].length === sides.size && SIDES[id].every((s) => sides.has(s)));
}

/** Numbers (from 1) of the masts that stand on a grandstand's footprint. */
export function mastsInStands(project: Project): number[] {
  const field = fieldOf(project);
  if (!field || !project.stands?.length) return [];
  const frame = pitchFrame(field);
  return masts(project)
    .filter((m) => {
      const [u, v] = frame.local(m.x, m.y);
      return project.stands!.some((s) => {
        const [u0, v0, u1, v1] = standRect(frame, s);
        return u > u0 && u < u1 && v > v0 && v < v1;
      });
    })
    .map((m) => m.id + 1);
}

export function makeStands(preset: StandsPreset, length: number, width: number, rows: number, roofed: boolean): Stand[] {
  const form: StandForm = {
    ...DEFAULT_STAND_FORM,
    sides: SIDES[preset],
    rows,
    distance: length >= 60 ? 6 : 2,
    cover: 0.9,
    canopy: roofed ? 2.6 : null,
  };
  return standsFrom(form, length, width);
}

/** Eye of a seated spectator above the tread of the row, m. */
export const EYE = 1.2;
/** Clearance over the head of the person in the row in front that counts as a view, m. */
export const CLEARANCE = 0.06;

export interface Sight {
  /** Smallest clearance over the head in front, m; negative means the view is blocked. */
  c: number;
  ok: boolean;
  /** Row (from 1) where it is smallest. */
  row: number;
  /** Smallest rise of a row that would give the clearance at these rows, depth and gap, m. */
  needRise: number;
}

/** Smallest clearance over the head in front and the row it happens in, m. */
function clearance(f: StandForm, side: Side): { c: number; row: number } {
  const rise = f.rows ? (heightOn(f, side) - f.front) / f.rows : f.rise;
  const run = (r: number) => f.distance + (r - 1) * f.rowDepth;
  const eye = (r: number) => f.front + (r - 1) * rise + EYE;
  let c = Infinity;
  let row = 1;
  for (let r = 2; r <= f.rows; r++) {
    const back = run(r);
    const front = run(r - 1);
    if (back <= 0.01) continue;
    const value = (eye(r) * front) / back - eye(r - 1);
    if (value < c) {
      c = value;
      row = r;
    }
  }
  return { c: Number.isFinite(c) ? c : 0, row };
}

/**
 * Sight lines inside a stand: from the eye of a spectator in a row to the near touchline, over the
 * head of the spectator in the row in front. A simplified C-value: the full check also looks at
 * the far touchline and at the nearest corner of the pitch.
 */
export function sightLine(f: StandForm, side: Side): Sight {
  const { c, row } = clearance(f, side);
  let needRise = 0.05;
  if (c < CLEARANCE) {
    // Bisection on the rise: every row leans a little more, the height follows.
    let lo = 0.05;
    let hi = 1.2;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      const kept = f.heights ? { ...f.heights, [side]: f.front + f.rows * mid } : undefined;
      if (clearance({ ...f, rise: mid, heights: kept }, side).c >= CLEARANCE) hi = mid;
      else lo = mid;
    }
    needRise = round3(hi);
  }
  return { c: Math.round(c * 1000) / 1000, ok: c >= CLEARANCE - 1e-9, row, needRise };
}

/** The worst sight line of the stands of a form. */
export function worstSight(f: StandForm): (Sight & { side: Side }) | undefined {
  let worst: (Sight & { side: Side }) | undefined;
  for (const side of f.sides) {
    const sight = sightLine(f, side);
    if (!worst || sight.c < worst.c) worst = { ...sight, side };
  }
  return worst;
}
