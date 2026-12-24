/**
 * What a person standing on the pitch sees. The same photometry as the calculation, but the eye is
 * the point of interest: how bright a lamp is at that distance and angle, how much light falls on
 * the face, and the CIE 112 glare rating for the direction the person looks.
 */
import type { Project, Vec3 } from '../model';
import { glareFor } from './glare';
import { illuminanceFrom, intensityTowards, toSource, type Source } from './illuminance';
import { blockerFor } from './occlusion';
import { fieldOf } from '../project/frame';

const RAD = Math.PI / 180;

/** Height of the eyes above the ground, m. */
export const EYE_HEIGHT = 1.6;

export interface Viewer {
  /** Where the person stands, m. */
  x: number;
  y: number;
  /** Direction of the view in plan, degrees from +X towards +Y. */
  azimuth: number;
  /** Above the horizon, degrees (negative — down). */
  pitch: number;
  /** Ground level, m. */
  ground?: number;
  /** Stature of the person, m: an adult is 1,75, a child of eight about 1,25. */
  height?: number;
}

/** Stature of an adult, m — the default when no one asked for another. */
export const PERSON_HEIGHT = 1.75;
/** Height of the eyes above the ground for a person of that stature, m. */
export const eyeHeightOf = (viewer: { height?: number }): number =>
  EYE_HEIGHT * ((viewer.height ?? PERSON_HEIGHT) / PERSON_HEIGHT);

export interface SeenSource {
  /** Luminaire id in the project. */
  id: number;
  /** Distance from the eye, m. */
  distance: number;
  /** Angle from the line of sight, degrees. */
  angle: number;
  /** The lamp is in front of the person (within 90°). */
  inView: boolean;
  /** Luminous intensity towards the eye, cd. */
  intensity: number;
  /** Luminance of the emitting surface, cd/m². */
  luminance: number;
  /** Illuminance the lamp gives at the eye, lx. */
  eyeLux: number;
  /** Hidden by a stand or a building. */
  blocked: boolean;
  /** The angle is inside the 60° sector that CIE 112 counts as veiling glare. */
  veiling: boolean;
}

export const eyeOf = (viewer: Viewer): Vec3 => [viewer.x, viewer.y, (viewer.ground ?? 0) + eyeHeightOf(viewer)];

/** Unit vector of the line of sight. */
export function gaze({ azimuth, pitch }: Viewer): Vec3 {
  const p = pitch * RAD;
  return [Math.cos(p) * Math.cos(azimuth * RAD), Math.cos(p) * Math.sin(azimuth * RAD), Math.sin(p)];
}

const sourcesOf = (project: Project): Source[] =>
  project.lums.flatMap((lum) => {
    const type = project.types.find((t) => t.id === lum.typeId);
    return type ? [toSource(lum, type)] : [];
  });

/** Every lamp as the eye sees it: angle, intensity and brightness, nearest to the line of sight first. */
export function seenSources(project: Project, viewer: Viewer): SeenSource[] {
  const types = new Map(project.types.map((t) => [t.id, t]));
  const eye = eyeOf(viewer);
  const dir = gaze(viewer);
  const blocked = blockerFor(fieldOf(project), project.stands, project.buildings);
  const out: SeenSource[] = [];
  for (const lum of project.lums) {
    const type = types.get(lum.typeId);
    if (!type) continue;
    const s = toSource(lum, type);
    const dx = s.x - eye[0];
    const dy = s.y - eye[1];
    const dz = s.z - eye[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    const distance = Math.sqrt(d2);
    if (distance < 0.2) continue;
    const cos = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / distance;
    const angle = Math.acos(Math.max(-1, Math.min(1, cos))) / RAD;
    const intensity = intensityTowards(s, -dx / distance, -dy / distance, -dz / distance);
    const hidden = blocked?.(s.x, s.y, s.z, eye[0], eye[1], eye[2]) ?? false;
    // The lamp is rarely looked at straight on, and its emitting area is what the eye sees: the
    // luminance falls with the cosine to the line of sight.
    const [lw, lh] = type.lumArea;
    const area = Math.max(0.002, Math.max(0, lw) * Math.max(0, lh)) * Math.max(0.15, Math.abs(cos));
    out.push({
      id: lum.id,
      distance,
      angle,
      inView: angle < 90,
      intensity: hidden ? 0 : intensity,
      luminance: hidden ? 0 : intensity / area,
      eyeLux: hidden ? 0 : (intensity * Math.max(0, cos)) / d2,
      blocked: hidden,
      veiling: angle <= 60 && !hidden,
    });
  }
  return out.sort((a, b) => a.angle - b.angle);
}

export interface ViewFigures {
  /** Glare rating of this view (CIE 112), 10…90. */
  gr: number;
  /** Lamps inside the 60° sector — those that make the glare. */
  veiling: SeenSource[];
  /** Lamps in front of the person. */
  inView: SeenSource[];
  /** The brightest lamp in view, cd/m². */
  maxLuminance: number;
  /** Illuminance on a vertical plane facing the view, lx — the light on the face. */
  faceLux: number;
  /** Illuminance on the grass at the person's feet, lx. */
  floorLux: number;
}

/** Illuminance at a point with a given normal, lx, maintenance included. */
function luxAt(project: Project, sources: Source[], at: Vec3, normal: Vec3): number {
  let sum = 0;
  for (const s of sources) sum += illuminanceFrom(s, at[0], at[1], at[2], normal);
  return sum * project.maintenance;
}

/** Average illuminance of the grass around the person: the background the GR formula asks for. */
function backgroundLux(project: Project, sources: Source[], viewer: Viewer): number {
  const ground = viewer.ground ?? 0;
  const ring = [0, 2, 4, 6].flatMap((r) =>
    Array.from({ length: 8 }, (_, k) => {
      const a = (k / 8) * 2 * Math.PI;
      return [viewer.x + r * Math.cos(a), viewer.y + r * Math.sin(a)] as [number, number];
    }),
  );
  let sum = 0;
  for (const [x, y] of ring) sum += luxAt(project, sources, [x, y, ground], [0, 0, 1]);
  return sum / ring.length;
}

/**
 * Figures for the view: glare rating, the lamps that make it, the light on the face and under the
 * feet. `reflectance` is the ground reflectance DIALux asks for in the GR formula.
 */
export function viewFigures(project: Project, viewer: Viewer, reflectance = 0.2): ViewFigures {
  const eye = eyeOf(viewer);
  const sources = sourcesOf(project);
  const seen = seenSources(project, viewer);
  const dir = gaze(viewer);
  const face: Vec3 = [dir[0], dir[1], 0];
  const length = Math.hypot(face[0], face[1]) || 1;
  face[0] /= length;
  face[1] /= length;
  const blocked = blockerFor(fieldOf(project), project.stands, project.buildings);
  const background = Math.max(1, backgroundLux(project, sources, viewer));
  // Count only what is inside the 60° cone the person actually looks into: glare depends on the
  // direction of the view, so looking at the grass is not the same as looking into a lamp.
  const inCone = sources.filter((s) => {
    const dx = s.x - eye[0];
    const dy = s.y - eye[1];
    const dz = s.z - eye[2];
    const d = Math.hypot(dx, dy, dz) || 1;
    return (dx * dir[0] + dy * dir[1] + dz * dir[2]) / d >= Math.cos(60 * RAD);
  });
  const gr = glareFor(eye, dir, inCone, background, reflectance, project.maintenance, blocked);
  const inView = seen.filter((s) => s.inView);
  return {
    gr,
    veiling: seen.filter((s) => s.veiling && s.intensity > 0),
    inView,
    maxLuminance: inView.reduce((m, s) => Math.max(m, s.luminance), 0),
    faceLux: luxAt(project, sources, eye, face),
    floorLux: luxAt(project, sources, [viewer.x, viewer.y, viewer.ground ?? 0], [0, 0, 1]),
  };
}

export interface PersonShadow {
  /** Outline of the shadow on the ground, world x/y in metres. */
  points: [number, number][];
  /** 0…1 — the share of the light on the person that this lamp gives. */
  strength: number;
}

/** Convex hull of a few points, counter-clockwise — the shadow of a body seen from above. */
function hull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of pts.slice().reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * The shadow the person casts, one outline per lamp that lights them: tall and long under a low
 * lamp, a small pool under a lamp straight overhead. The same photometry decides which lamps count,
 * so a lamp that the calculation does not see cannot cast a shadow either.
 */
export function personShadow(project: Project, viewer: Viewer, count = 3): PersonShadow[] {
  const ground = viewer.ground ?? 0;
  const eye = eyeOf(viewer);
  // What a stand or a building hides from the person casts no light on them and no shadow either.
  const blocked = blockerFor(fieldOf(project), project.stands, project.buildings);
  const aboveHead = sourcesOf(project).filter(
    (s) => s.z - ground > eye[2] - ground + 0.2 && !blocked?.(s.x, s.y, s.z, viewer.x, viewer.y, eye[2]),
  );
  const lit = aboveHead
    .map((s) => ({ s, lux: illuminanceFrom(s, viewer.x, viewer.y, eye[2], [0, 0, 1]) }))
    .filter((v) => v.lux > 0.01)
    .sort((a, b) => b.lux - a.lux)
    .slice(0, count);
  const total = lit.reduce((sum, v) => sum + v.lux, 0);
  if (!total) return [];
  // The body as a stack of circles: height above the floor and radius. Projecting them gives a
  // shadow with a body, not a line — wide near the feet, narrow at the head.
  // The body is described for an adult and scaled to the person's stature.
  const k = (viewer.height ?? PERSON_HEIGHT) / PERSON_HEIGHT;
  const body: [number, number][] = [
    [1.72, 0.08],
    [1.58, 0.11],
    [1.4, 0.19],
    [1.1, 0.17],
    [0.85, 0.16],
    [0.45, 0.13],
    [0.08, 0.1],
  ].map(([z, r]) => [z * k, r * k]);
  return lit.map(({ s, lux }) => {
    const points: [number, number][] = [];
    for (const [z, r] of body) {
      const t = Math.min(12, (s.z - ground) / Math.max(0.15, s.z - ground - z));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const px = viewer.x + r * Math.cos(a);
        const py = viewer.y + r * Math.sin(a);
        points.push([s.x + t * (px - s.x), s.y + t * (py - s.y)]);
      }
    }
    return { points: hull(points), strength: lux / total };
  });
}

/** A short verdict for the panel: does this view dazzle, and how much. */
export function glareVerdict(gr: number, limit: number): { text: string; level: 'ok' | 'warn' | 'bad' } {
  if (gr <= limit - 10) return { text: 'не слепит', level: 'ok' };
  if (gr <= limit) return { text: 'на границе нормы', level: 'warn' };
  return { text: 'слепит', level: 'bad' };
}
