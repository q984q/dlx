/**
 * Glare rating by CIE 112 (GR = 27 + 24 lg(Lvl / Lve^0.9)).
 * Not compared with DIALux: the project files we have contain no saved GR results.
 */
import type { Area, Vec3 } from '../model';
import { gridPoints, intensityTowards, type Source } from './illuminance';
import type { Blocker } from './occlusion';

const RAD = Math.PI / 180;
const EYE_HEIGHT = 1.5;
/** The observer looks 2° below the horizon. */
const DOWN = 2 * RAD;

export function glareRating(
  eye: Vec3,
  azimuth: number,
  sources: Source[],
  avgLux: number,
  reflectance: number,
  maintenance: number,
  blocked?: Blocker,
): number {
  // The standard observer looks 2° below the horizon.
  return glareFor(eye, [Math.cos(DOWN) * Math.cos(azimuth * RAD), Math.cos(DOWN) * Math.sin(azimuth * RAD), -Math.sin(DOWN)], sources, avgLux, reflectance, maintenance, blocked);
}

/** The same CIE 112 rating for an arbitrary line of sight — used when a person walks and looks around. */
export function glareFor(
  eye: Vec3,
  view: Vec3,
  sources: Source[],
  avgLux: number,
  reflectance: number,
  maintenance: number,
  blocked?: Blocker,
): number {
  const [vx, vy, vz] = view;
  let veiling = 0;
  for (const s of sources) {
    const dx = s.x - eye[0];
    const dy = s.y - eye[1];
    const dz = s.z - eye[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(d2);
    const cos = (dx * vx + dy * vy + dz * vz) / d;
    const theta = Math.acos(Math.max(-1, Math.min(1, cos))) / RAD;
    // CIE 112 defines the veiling luminance for sources 1.5°–60° off the line of sight.
    if (theta > 60 || blocked?.(s.x, s.y, s.z, eye[0], eye[1], eye[2])) continue;
    const eyeLux = (intensityTowards(s, -dx / d, -dy / d, -dz / d) * cos) / d2;
    veiling += (10 * eyeLux * maintenance) / Math.max(theta, 1.5) ** 2;
  }
  const environment = (0.035 * reflectance * avgLux) / Math.PI;
  if (veiling <= 0 || environment <= 0) return 10;
  const gr = 27 + 24 * Math.log10(veiling / environment ** 0.9);
  return Math.max(10, Math.min(90, gr));
}

export interface GlareSurvey {
  max: number;
  at: Vec3;
  azimuth: number;
  /** Worst rating at each observer position. */
  points: { x: number; y: number; gr: number }[];
}

/** Observers on an 11×7 lattice over the area, each looking every 45°. */
export function glareSurvey(
  area: Area,
  sources: Source[],
  avgLux: number,
  reflectance: number,
  maintenance: number,
  blocked?: Blocker,
): GlareSurvey {
  const height = area.center[2] + EYE_HEIGHT;
  const pts = gridPoints(area, 11, 7, height);
  const result: GlareSurvey = { max: 0, at: [0, 0, height], azimuth: 0, points: [] };
  for (let k = 0; k < pts.length; k += 3) {
    const eye: Vec3 = [pts[k], pts[k + 1], pts[k + 2]];
    let worst = 0;
    for (let azimuth = 0; azimuth < 360; azimuth += 45) {
      const gr = glareRating(eye, azimuth, sources, avgLux, reflectance, maintenance, blocked);
      worst = Math.max(worst, gr);
      if (gr > result.max) Object.assign(result, { max: gr, at: eye, azimuth });
    }
    result.points.push({ x: eye[0], y: eye[1], gr: worst });
  }
  return result;
}
