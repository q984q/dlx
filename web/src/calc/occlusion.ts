/**
 * Shadows of grandstands: the seating (a wedge rising away from the pitch) and the canopy slab.
 * Nothing else in the model casts shadows.
 */
import type { Area, Building, Stand } from '../model';
import { pitchFrame, type Frame } from '../project/frame';

export const CANOPY_THICKNESS = 0.35;
export const standDepth = (s: Stand) => s.rows * s.rowDepth;
export const standTop = (s: Stand) => s.front + s.rows * s.rise;
export const alongTouchline = (s: Stand) => s.side === 'north' || s.side === 'south';
export const sideSign = (s: Stand) => (s.side === 'north' || s.side === 'east' ? 1 : -1);

/** Footprint in pitch coordinates: [u0, v0, u1, v1]. */
export function standRect(frame: Frame, s: Stand): [number, number, number, number] {
  const sign = sideSign(s);
  const along = alongTouchline(s);
  const near = sign * ((along ? frame.width : frame.length) / 2 + s.distance);
  const far = near + sign * standDepth(s);
  const [a, b] = [Math.min(near, far), Math.max(near, far)];
  return along ? [-s.length / 2, a, s.length / 2, b] : [a, -s.length / 2, b, s.length / 2];
}

/** True when the straight line from a to b passes through a stand. */
export type Blocker = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;

// Clipping interval of the segment parameter (Cyrus–Beck); the inside of a half-space is f ≤ 0.
let lo = 0;
let hi = 1;
function clip(fa: number, fb: number): boolean {
  if (fa > 0 && fb > 0) return false;
  if (fa > 0) lo = Math.max(lo, fa / (fa - fb));
  else if (fb > 0) hi = Math.min(hi, fa / (fa - fb));
  return lo < hi;
}

/** True when the segment passes through a box standing on the ground. */
function hitsBox(b: Building, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ground: number): boolean {
  const cos = Math.cos(b.angle);
  const sin = Math.sin(b.angle);
  const ua = (ax - b.x) * cos + (ay - b.y) * sin;
  const va = -(ax - b.x) * sin + (ay - b.y) * cos;
  const ub = (bx - b.x) * cos + (by - b.y) * sin;
  const vb = -(bx - b.x) * sin + (by - b.y) * cos;
  const hw = b.w / 2;
  const hd = b.d / 2;
  lo = 1e-6;
  hi = 1 - 1e-6;
  return (
    clip(ua - hw, ub - hw) &&
    clip(-ua - hw, -ub - hw) &&
    clip(va - hd, vb - hd) &&
    clip(-va - hd, -vb - hd) &&
    clip(ground - az, ground - bz) &&
    clip(az - ground - b.h, bz - ground - b.h)
  );
}

export function blockerFor(field: Area | undefined, stands: Stand[] | undefined, buildings?: Building[]): Blocker | undefined {
  const boxes = (buildings ?? []).filter((b) => b.h > 0.01);
  if (!field || (!stands?.length && !boxes.length)) return undefined;
  const frame = pitchFrame(field);
  const [cx, cy] = field.center;
  const solids = (stands ?? []).map((s) => {
    const along = alongTouchline(s);
    const sign = sideSign(s);
    const [ox, oy] = along ? frame.ev : frame.eu;
    const [tx, ty] = along ? frame.eu : frame.ev;
    return {
      ox: ox * sign,
      oy: oy * sign,
      tx,
      ty,
      offset: (along ? frame.width : frame.length) / 2 + s.distance,
      half: s.length / 2,
      depth: standDepth(s),
      front: s.front,
      slope: s.rise / s.rowDepth,
      roof: s.roof,
    };
  });

  return (ax, ay, az, bx, by, bz) => {
    for (const s of solids) {
      // s: distance beyond the first row, t: along the stand, z: above ground.
      const sa = (ax - cx) * s.ox + (ay - cy) * s.oy - s.offset;
      const sb = (bx - cx) * s.ox + (by - cy) * s.oy - s.offset;
      if (sa <= 0 && sb <= 0) continue;
      const ta = (ax - cx) * s.tx + (ay - cy) * s.ty;
      const tb = (bx - cx) * s.tx + (by - cy) * s.ty;
      const za = az - frame.ground;
      const zb = bz - frame.ground;
      for (let part = 0; part < 2; part++) {
        if (part === 1 && s.roof === undefined) break;
        lo = 1e-6;
        hi = 1 - 1e-6;
        const inside =
          clip(ta - s.half, tb - s.half) &&
          clip(-ta - s.half, -tb - s.half) &&
          clip(-sa, -sb) &&
          clip(sa - s.depth, sb - s.depth) &&
          (part === 0
            ? clip(-za, -zb) && clip(za - s.front - s.slope * sa, zb - s.front - s.slope * sb)
            : clip(s.roof! - za, s.roof! - zb) && clip(za - s.roof! - CANOPY_THICKNESS, zb - s.roof! - CANOPY_THICKNESS));
        if (inside) return true;
      }
    }
    for (const b of boxes) if (hitsBox(b, ax, ay, az, bx, by, bz, frame.ground)) return true;
    return false;
  };
}
