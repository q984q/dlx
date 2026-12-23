/**
 * Direct illuminance from floodlights (no reflections, no obstructions). Point source placed
 * `offset` metres along the aiming axis, C-gamma intensity table, inverse square law.
 */
import type { Area, Luminaire, LumType, Photometry, Vec3 } from '../model';
import type { Blocker } from './occlusion';

const DEG = 180 / Math.PI;

/** Index k with a[k] <= v < a[k+1], clamped to a valid segment. */
function segment(a: number[], v: number): number {
  let lo = 0;
  let hi = a.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (a[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Intensity in cd/klm, bilinear in C (periodic) and gamma. */
export function intensity({ c, g, i }: Photometry, cDeg: number, gDeg: number): number {
  const last = g.length - 1;
  if (gDeg > g[last] + 1e-9) return 0;
  const j = segment(g, gDeg);
  const fg = Math.min(1, (gDeg - g[j]) / (g[j + 1] - g[j]));
  const n = c.length;
  if (n === 1) return i[0][j] + (i[0][j + 1] - i[0][j]) * fg;
  const v = ((cDeg % 360) + 360) % 360;
  let k: number;
  let next: number;
  let end: number;
  if (v >= c[n - 1]) {
    k = n - 1;
    next = 0;
    end = 360;
  } else {
    k = segment(c, v);
    next = k + 1;
    end = c[next];
  }
  const fc = end > c[k] ? (v - c[k]) / (end - c[k]) : 0;
  const a = i[k][j] + (i[k][j + 1] - i[k][j]) * fg;
  const b = i[next][j] + (i[next][j + 1] - i[next][j]) * fg;
  return a + (b - a) * fc;
}

export interface Source {
  x: number;
  y: number;
  z: number;
  r: number[];
  /** Kilolumens, including the luminaire's correction factor. */
  klm: number;
  photometry: Photometry;
}

export function toSource(lum: Luminaire, type: LumType): Source {
  const axis = lum.rot[2];
  return {
    x: lum.pos[0] - axis[0] * type.offset,
    y: lum.pos[1] - axis[1] * type.offset,
    z: lum.pos[2] - axis[2] * type.offset,
    r: lum.rot.flat(),
    klm: (lum.flux * lum.factor) / 1000,
    photometry: type.photometry,
  };
}

/** Intensity (cd) a source sends along the unit vector (ux, uy, uz). */
export function intensityTowards(s: Source, ux: number, uy: number, uz: number): number {
  const r = s.r;
  const lz = ux * r[6] + uy * r[7] + uz * r[8];
  const gamma = Math.acos(Math.max(-1, Math.min(1, -lz))) * DEG;
  if (gamma > s.photometry.g[s.photometry.g.length - 1] + 1e-9) return 0;
  const c = Math.atan2(ux * r[3] + uy * r[4] + uz * r[5], ux * r[0] + uy * r[1] + uz * r[2]) * DEG;
  return intensity(s.photometry, c, gamma) * s.klm;
}

/** Illuminance from one source on a surface at p with unit normal n, without maintenance factor. */
export function illuminanceFrom(s: Source, px: number, py: number, pz: number, n: Vec3): number {
  const wx = px - s.x;
  const wy = py - s.y;
  const wz = pz - s.z;
  const d2 = wx * wx + wy * wy + wz * wz;
  const d = Math.sqrt(d2);
  if (d < 1e-6) return 0;
  const cos = -(wx * n[0] + wy * n[1] + wz * n[2]) / d;
  if (cos <= 0) return 0;
  return (intensityTowards(s, wx / d, wy / d, wz / d) * cos) / d2;
}

/**
 * Points of a rectangle, row-major with x running fastest (DIALux's order).
 *
 * The nodes sit on the edges of the rectangle, not in the middle of cells: EN 12193 §3.3 defines
 * the measuring grid by its four corner points, so for a 105 m pitch and 21 nodes the step is
 * 105/(21−1) = 5,25 m and the corners themselves are measured. Cell centres leave a 2,5 m strip
 * along the touchlines unmeasured — that is where the darkest strip of a pitch is.
 * With a single node along an axis the point goes to the centre.
 */
export function gridPoints(
  area: Area,
  nx: number,
  ny: number,
  height = area.center[2],
  metric: 'nodes' | 'cells' = 'cells',
): Float64Array {
  const out = new Float64Array(nx * ny * 3);
  const edges = metric === 'nodes';
  const du = edges ? (nx > 1 ? area.width / (nx - 1) : 0) : area.width / nx;
  const dv = edges ? (ny > 1 ? area.height / (ny - 1) : 0) : area.height / ny;
  let o = 0;
  for (let j = 0; j < ny; j++) {
    const v = edges ? (ny > 1 ? -area.height / 2 + j * dv : 0) : -area.height / 2 + ((j + 0.5) * area.height) / ny;
    for (let i = 0; i < nx; i++) {
      const u = edges ? (nx > 1 ? -area.width / 2 + i * du : 0) : -area.width / 2 + ((i + 0.5) * area.width) / nx;
      out[o++] = area.center[0] + area.ax[0] * u + area.ay[0] * v;
      out[o++] = area.center[1] + area.ax[1] * u + area.ay[1] * v;
      out[o++] = height;
    }
  }
  return out;
}

/**
 * Sums illuminance over fixed points, remembering each luminaire's contribution so that
 * moving one aim point only recalculates that luminaire.
 */
export function createEvaluator(points: Float64Array, normal: Vec3 = [0, 0, 1], blocked?: Blocker) {
  // One entry per luminaire id, so the cache cannot outgrow the project.
  const cache = new Map<number, { lum: Luminaire; type: LumType; values: Float32Array }>();
  const count = points.length / 3;
  return (lums: Luminaire[], types: LumType[], maintenance: number): Float64Array => {
    const byId = new Map(types.map((t) => [t.id, t]));
    const total = new Float64Array(count);
    for (const lum of lums) {
      const type = byId.get(lum.typeId);
      if (!type) continue;
      let hit = cache.get(lum.id);
      if (!hit || hit.lum !== lum || hit.type !== type) {
        const source = toSource(lum, type);
        const values = hit?.values ?? new Float32Array(count); // reuse the buffer while dragging
        for (let k = 0; k < count; k++) {
          const x = points[3 * k];
          const y = points[3 * k + 1];
          const z = points[3 * k + 2];
          const e = illuminanceFrom(source, x, y, z, normal);
          values[k] = e && blocked?.(source.x, source.y, source.z, x, y, z) ? 0 : e;
        }
        hit = { lum, type, values };
        cache.set(lum.id, hit);
      }
      for (let k = 0; k < count; k++) total[k] += hit.values[k];
    }
    for (let k = 0; k < count; k++) total[k] *= maintenance;
    return total;
  };
}

export interface Stats {
  avg: number;
  min: number;
  max: number;
  /** min / average */
  u0: number;
  /** min / max */
  u1: number;
}

export function stats(values: ArrayLike<number>): Stats {
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let k = 0; k < values.length; k++) {
    const v = values[k];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!values.length) return { avg: 0, min: 0, max: 0, u0: 0, u1: 0 };
  const avg = sum / values.length;
  return { avg, min, max, u0: avg ? min / avg : 0, u1: max ? min / max : 0 };
}
