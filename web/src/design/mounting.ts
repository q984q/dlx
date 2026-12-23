/**
 * Where the floodlights stand and how high, as the trade does it for each sport.
 *
 * The trade uses a handful of arrangements, and which one is allowed depends on the sport and on the
 * level: four corner masts (the cheapest, used for club grounds and for stadiums where a stand would
 * block a mast on the side), four or six masts along the touchlines (the usual football, hockey and
 * rugby arrangement, and lower masts are enough), a ring of six to eight masts around a running
 * track, and rows on the ceiling in a hall.
 *
 * Two rules keep the light out of people's eyes:
 *  - the lowest floodlight of a mast is seen from the centre of the pitch at about 25° or more
 *    (practice accepts 20°); below that, a player on the far side looks straight into the lamp;
 *  - a fitting is aimed no shallower than 25° above the horizon (65° from the vertical) — FIH says
 *    the same for hockey, and it is the geometry that keeps GR inside the class.
 *
 * Sources: EN 12193 (classes, GR, U0); FIFA/UEFA practice for football masts; FIH «Guide to the
 * artificial lighting of hockey pitches» (aiming ≤ 65° from nadir, masts ≥ 5 m behind the back lines
 * and ≥ 6 m behind the side lines); ITF Facilities Guide (sharp cut-off, 8–12 m columns beside the
 * total playing area for a single court); Thorn and Schréder handbooks for mast arrangements.
 */

export type MastScheme = 'corners' | 'sides' | 'perimeter';

export interface Spot {
  x: number;
  y: number;
}

/** The lowest floodlight seen from the centre of the pitch at this angle is comfortable. */
export const GLARE_GOOD = 25;
/** Below this the trade says the mast is too low or too far: players are looking into the lamps. */
export const GLARE_MIN = 20;
/** Aiming shallower than this above the horizon (65° from nadir) is not allowed. */
export const AIM_MIN_ABOVE = 25;
export const AIM_MAX_TILT = 90 - AIM_MIN_ABOVE;

/** Angle above the horizon at which the lowest floodlight stands, seen from the centre of the pitch. */
export const elevationTo = (height: number, distance: number): number =>
  distance <= 0.01 ? 90 : (Math.atan2(height, distance) * 180) / Math.PI;

/** How the angle reads to a person: fine, acceptable, or straight into the lamps. */
export function glareVerdict(angle: number): { ok: boolean; text: string } {
  if (angle >= GLARE_GOOD) return { ok: true, text: `лучше 25° (${Math.round(angle)}°)` };
  if (angle >= GLARE_MIN) return { ok: true, text: `приемлемо (${Math.round(angle)}° при 25° в норме)` };
  return { ok: false, text: `низко (${Math.round(angle)}° при 25° в норме)` };
}

/** Distance from a mast to the far corner of the area it has to light. */
export function throwOf(spot: Spot, length: number, width: number): number {
  return Math.hypot(Math.abs(spot.x) + length / 2, Math.abs(spot.y) + width / 2);
}

/** Height that keeps the aiming angle at 65° from the vertical out to the furthest point. */
export const heightForThrow = (distance: number): number =>
  Math.ceil((distance / Math.tan((AIM_MAX_TILT * Math.PI) / 180)) * 10) / 10;

/**
 * Where the masts of a scheme stand, in pitch coordinates (the centre spot is the origin).
 * `runoff` keeps them outside the free zone; a stand on that side pushes them further out later.
 */
export function mastSpots({ length, width, runoff, scheme, count }: { length: number; width: number; runoff: number; scheme: MastScheme; count?: number }): Spot[] {
  const x = length / 2 + runoff;
  const y = width / 2 + runoff;
  /** How many masts stand on one side of a two-sided scheme. */
  const perSide = (n: number) => Math.max(1, Math.round(n / 2));
  if (scheme === 'sides') {
    // Four masts along the touchlines, at a quarter and three quarters of the length: the usual
    // football, hockey and rugby arrangement, and the one that needs the lowest masts. A club ground
    // and a tennis court of class II take six — three a side, evenly spaced.
    const per = perSide(count ?? 4);
    const spots: Spot[] = [];
    for (const side of [-y, y]) {
      for (let i = 0; i < per; i++) spots.push({ x: -length / 2 + (length * (i + 0.5)) / per, y: side });
    }
    return spots;
  }
  if (scheme === 'perimeter') {
    // A ring around a running track: two behind the ends of the straights, four beside the curves.
    const per = Math.max(1, Math.round(((count ?? 6) - 2) / 2));
    const spots: Spot[] = [
      { x: -x, y: 0 },
      { x, y: 0 },
    ];
    for (const side of [-y, y]) {
      for (let i = 0; i < per; i++) spots.push({ x: -length / 2 + (length * (i + 0.5)) / per, y: side });
    }
    return spots;
  }
  return [
    { x: -x, y: -y },
    { x, y: -y },
    { x, y },
    { x: -x, y },
  ];
}

/** A mast standing behind a stand: how far out it goes and how high its head has to be. */
export interface BehindStand {
  /** Side of the pitch the stand is on. */
  side: 'north' | 'south' | 'east' | 'west';
  /** From the pitch line to the first row, m. */
  distance: number;
  /** Depth of the stand from its first row to its back, m. */
  depth: number;
  /** Top of the seating, m. */
  top: number;
  /** Underside of the canopy, m; absent without one. */
  roof?: number;
}

/** The stand a mast at `spot` stands behind, if any: behind its footprint or inside it. */
export function standBehind(
  spot: Spot,
  stands: { side: 'north' | 'south' | 'east' | 'west'; distance: number; length: number; rows: number; rowDepth: number; rise: number; front: number; roof?: number }[],
  { length, width }: { length: number; width: number },
  /** A mast in the gap in front of a stand counts as standing behind it. */
  anyGap = false,
): BehindStand | undefined {
  for (const s of stands) {
    const along = s.side === 'north' || s.side === 'south';
    const sign = s.side === 'north' || s.side === 'east' ? 1 : -1;
    const reach = along ? width / 2 : length / 2;
    if (Math.sign(along ? spot.y : spot.x) !== sign) continue;
    if (Math.abs(along ? spot.x : spot.y) > s.length / 2) continue;
    const out = Math.abs(along ? spot.y : spot.x) - reach;
    if (out < s.distance - 0.5) {
      // In front of the first row: only counts when the masts are asked to go behind the stands.
      if (!anyGap) continue;
    }
    return {
      side: s.side,
      distance: s.distance,
      depth: s.rows * s.rowDepth,
      top: s.front + s.rows * s.rise,
      roof: s.roof,
    };
  }
  return undefined;
}

/**
 * The masts of a template after the stands have had their say: a mast that would stand in a stand or
 * just in front of it moves behind it, and its head rises above the canopy, because a lamp behind a
 * roof lights nothing.
 */
export function placeMasts(
  spots: Spot[],
  stands: Parameters<typeof standBehind>[1],
  size: { length: number; width: number },
  baseHeight: number,
  /** Stand the masts behind the stands even when there is room in front of them. */
  behindStands = false,
): { x: number; y: number; z: number; behind?: BehindStand; moved: boolean; raised: boolean }[] {
  return spots.map((spot) => {
    const behind = standBehind(spot, stands, size, behindStands);
    if (!behind) return { x: spot.x, y: spot.y, z: baseHeight, moved: false, raised: false };
    const sign = behind.side === 'north' || behind.side === 'east' ? 1 : -1;
    const along = behind.side === 'north' || behind.side === 'south';
    const reach = (along ? size.width : size.length) / 2;
    // Just behind the back row, with a walkway for maintenance.
    const out = reach + behind.distance + behind.depth + 2.5;
    const z = Math.max(baseHeight, (behind.roof ?? behind.top) + 2);
    return along
      ? { x: spot.x, y: sign * out, z, behind, moved: true, raised: z > baseHeight + 0.05 }
      : { x: sign * out, y: spot.y, z, behind, moved: true, raised: z > baseHeight + 0.05 };
  });
}
