/**
 * Where the masts can stand. Positions are in pitch coordinates and mirrored about both axes.
 * Heights follow the usual rule that a floodlight is at least 25° above the horizontal seen
 * from the middle of the pitch (sideline masts: from the centre line).
 */
import { standDepth } from '../calc/occlusion';
import type { Side, Stand } from '../model';

export type SchemeId = 'c4' | 's4' | 's6' | 'c4s2' | 'm8' | 's8' | 'current' | 'custom';

export interface MastSpot {
  u: number;
  v: number;
  /** Mounting height above the ground, m. */
  h: number;
}

export interface Layout {
  id: SchemeId;
  name: string;
  /** All masts, in no particular order. */
  masts: MastSpot[];
  /** A taller variant of the same plan. */
  tall?: boolean;
}

export const SCHEME_NAMES: Record<SchemeId, string> = {
  c4: '4 мачты по углам',
  s4: '4 мачты вдоль боковых',
  s6: '6 мачт вдоль боковых',
  c4s2: '6 мачт: углы и середины боковых',
  m8: '8 мачт: углы и боковые',
  s8: '8 мачт вдоль боковых',
  current: 'Ваши мачты',
  custom: 'Свои мачты',
};

const RAD = Math.PI / 180;

/** Distance from a pitch line to where a mast may stand on that side. */
function clearance(stands: Stand[], sides: Side[], free: number) {
  return Math.max(free, ...stands.filter((s) => sides.includes(s.side)).map((s) => s.distance + standDepth(s) + 1.5));
}

/** Lowest head that looks over the canopy of the stand it stands behind. */
function overRoof(stands: Stand[], sides: Side[], behind: number, reach: number) {
  let height = 0;
  for (const s of stands) {
    if (s.roof === undefined || !sides.includes(s.side)) continue;
    height = Math.max(height, ((s.roof + 0.35) * (behind + reach)) / (s.distance + reach));
  }
  return height;
}

/** The mast and its mirror images, without duplicates. */
export function mirrored({ u, v, h }: MastSpot): MastSpot[] {
  const us = u ? [-u, u] : [0];
  const vs = v ? [-v, v] : [0];
  return us.flatMap((a) => vs.map((b) => ({ u: a, v: b, h })));
}

export function layouts(length: number, width: number, stands: Stand[] = [], height?: number): Layout[] {
  const full = length >= 60;
  const [freeSide, freeEnd, lowest] = full ? [6, 7.5, 15] : [1.5, 2, 8];
  const sideClear = clearance(stands, ['north', 'south'], freeSide);
  const endClear = clearance(stands, ['east', 'west'], freeEnd);

  const tan25 = Math.tan(25 * RAD);
  const round = (v: number) => Math.ceil(v - 1e-6);

  // Corner masts: outside the 15° zone beside each goal line.
  const cv = width / 2 + Math.max(sideClear, (full ? 0.18 : 0.08) * width);
  const cu = length / 2 + Math.max(endClear, (full ? 0.13 : 0.05) * length, Math.tan(16 * RAD) * cv);
  const sv = width / 2 + Math.max(sideClear, (full ? 0.15 : 0.08) * width);

  const corner: MastSpot = { u: cu, v: cv, h: 0 };
  corner.h = height ?? round(Math.max(lowest, Math.hypot(cu, cv) * tan25, overRoof(stands, ['north', 'south'], cv - width / 2, width / 4)));
  // A canopy behind which the mast stands must not hide the near part of the pitch: the usual
  // mast sees over it down to a quarter of the width, a tall one right to the touchline.
  const side = (u: number, tall = false): MastSpot => ({
    u,
    v: sv,
    h:
      height ??
      round(Math.max(lowest, sv * tan25 * (tall ? 1.35 : 1), overRoof(stands, ['north', 'south'], sv - width / 2, tall ? 0.5 : width / 4))),
  });

  const plan = (tall: boolean): [SchemeId, MastSpot[]][] => [
    ['s4', [side(0.3 * length, tall)]],
    ['s6', [side(0.33 * length, tall), side(0, tall)]],
    ['s8', [side(0.375 * length, tall), side(0.125 * length, tall)]],
  ];
  const out: Layout[] = [];
  const add = (id: SchemeId, spots: MastSpot[], tall?: boolean) =>
    out.push({ id, name: SCHEME_NAMES[id], masts: spots.flatMap(mirrored), tall });

  add('c4', [corner]);
  for (const [id, spots] of plan(false)) {
    if (full || id !== 's8') add(id, spots);
  }
  add('c4s2', [corner, { ...side(0), h: Math.max(side(0).h, Math.round(corner.h * 0.8)) }]);
  if (full) add('m8', [corner, { ...side(length / 6), h: corner.h }]);
  if (height === undefined) {
    for (const [id, spots] of plan(true)) {
      if (full || id !== 's8') add(id, spots, true);
    }
  }
  return out;
}
