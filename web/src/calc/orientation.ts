/**
 * Luminaire orientation as DIALux stores it for floodlights: the axis (local -Z) points at the
 * aim point, C0 stays horizontal to the right of the aiming direction and C90 faces forward.
 * `spin` rotates the luminaire about its own axis away from that position.
 */
import type { Mat3, Vec3 } from '../model';

const RAD = Math.PI / 180;

export interface Aim {
  /** Aiming direction in plan, degrees from +X towards +Y. */
  azimuth: number;
  /** Angle of the axis from straight down, degrees. */
  tilt: number;
  spin: number;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export function orientationOf(rot: Mat3): Aim {
  const [r0, , r2] = rot;
  const tilt = Math.acos(clamp(r2[2])) / RAD;
  const horizontal = Math.hypot(r2[0], r2[1]);
  if (horizontal < 1e-9) {
    return { azimuth: Math.atan2(r0[0], -r0[1]) / RAD, tilt, spin: 0 };
  }
  const azimuth = Math.atan2(-r2[1], -r2[0]) / RAD;
  const base = rotationFrom({ azimuth, tilt, spin: 0 });
  const spin = Math.atan2(dot(r0, base[1]), dot(r0, base[0])) / RAD;
  return { azimuth, tilt, spin: Math.abs(spin) < 1e-6 ? 0 : spin };
}

export function rotationFrom({ azimuth, tilt, spin }: Aim): Mat3 {
  const a = azimuth * RAD;
  const t = tilt * RAD;
  const s = spin * RAD;
  const r2: Vec3 = [-Math.sin(t) * Math.cos(a), -Math.sin(t) * Math.sin(a), Math.cos(t)];
  const c0: Vec3 = [Math.sin(a), -Math.cos(a), 0];
  const c1 = cross(r2, c0);
  const r0 = c0.map((v, k) => Math.cos(s) * v + Math.sin(s) * c1[k]) as Vec3;
  return [r0, cross(r2, r0), r2];
}

/** Where the aiming axis meets the horizontal plane z = `height`; null if it never does. */
export function aimPoint(pos: Vec3, rot: Mat3, height = 0): Vec3 | null {
  const axis = rot[2];
  if (axis[2] <= 1e-6) return null;
  const k = (pos[2] - height) / axis[2];
  if (k < 0) return null;
  return [pos[0] - axis[0] * k, pos[1] - axis[1] * k, height];
}

/** New rotation that points the axis at `target`, keeping the spin. */
export function aimAt(pos: Vec3, rot: Mat3, target: Vec3): Mat3 {
  const current = orientationOf(rot);
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  const plan = Math.hypot(dx, dy);
  const tilt = Math.atan2(plan, -dz) / RAD;
  const azimuth = plan < 1e-9 ? current.azimuth : Math.atan2(dy, dx) / RAD;
  return rotationFrom({ azimuth, tilt, spin: current.spin });
}
