/**
 * ACIS models inside a DIALux project: the CAD bodies of the scene (a tent, an air dome, a hall)
 * are stored as ACIS text (`point`, `plane-surface`, `face` …), one block per body. From those we
 * take only what lighting needs — the box that encloses the luminaires and the silhouette of its
 * shell, so that the reflected light can be counted and the object can be drawn.
 */
import type { Shell, Vec3 } from '../model';

const BLOCK_START = /^[0-9]+ DIALux .*ACIS.*$/gm;

export interface AcisBody {
  /** Position of the block in the unpacked project data. */
  at: number;
  points: Vec3[];
  /** Planes of the body: a point of the plane and its normal. */
  planes: { point: Vec3; normal: Vec3 }[];
  box: { min: Vec3; max: Vec3 };
}

const nums = (line: string, from: number, to: number) =>
  line.split(/\s+/).slice(from, to).map(Number);

/** Every ACIS body of the project, with the bounding box of its vertices. */
export function acisBodies(text: string): AcisBody[] {
  const out: AcisBody[] = [];
  const starts = [...text.matchAll(BLOCK_START)].map((m) => ({ at: m.index!, end: m.index! + m[0].length }));
  for (const [k, start] of starts.entries()) {
    const end = starts[k + 1]?.at ?? text.length;
    const body = text.slice(start.end, end);
    const points: Vec3[] = [];
    const planes: { point: Vec3; normal: Vec3 }[] = [];
    for (const line of body.split('\n')) {
      if (line.startsWith('point ')) {
        // point $-1 -1 -1 $-1 x y z #
        const v = nums(line, 5, 8);
        if (v.length === 3 && v.every(Number.isFinite)) points.push(v as Vec3);
      } else if (line.startsWith('plane-surface ')) {
        // plane-surface $-1 -1 -1 $-1 x y z nx ny nz ux uy uz …
        const v = nums(line, 5, 11);
        if (v.length === 6 && v.every(Number.isFinite)) planes.push({ point: v.slice(0, 3) as Vec3, normal: v.slice(3, 6) as Vec3 });
      }
    }
    if (!points.length) continue;
    const box = {
      min: [0, 1, 2].map((i) => Math.min(...points.map((p) => p[i]))) as Vec3,
      max: [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i]))) as Vec3,
    };
    out.push({ at: start.at, points, planes, box });
  }
  return out;
}

const inside = (box: AcisBody['box'], p: Vec3, slack = 0.5) =>
  [0, 1, 2].every((i) => p[i] >= box.min[i] - slack && p[i] <= box.max[i] + slack);

export interface EnclosureOptions {
  /** Luminaires of the project: the enclosure is the body that holds them. */
  lums: Vec3[];
  /** Fallback name for the object. */
  name?: string;
}

/**
 * The closed body the luminaires stand in — a tent, an air dome, a hall. A pitch lying on the
 * ground is a flat body and is not mistaken for one. Returns `undefined` for open-air projects.
 */
export function readEnclosure(text: string, { lums, name }: EnclosureOptions): Shell | undefined {
  const bodies = acisBodies(text).filter((b) => {
    const [dx, dy, dz] = [0, 1, 2].map((i) => b.box.max[i] - b.box.min[i]);
    if (dz < 3 || dx < 5 || dy < 5) return false;
    if (dx * dy < 50) return false;
    if (!lums.length) return false;
    const held = lums.filter((p) => inside(b.box, p)).length;
    return held / lums.length >= 0.8;
  });
  if (!bodies.length) return undefined;
  // The body with the most vertices is the one with the real shape; a bounding box has eight.
  const body = bodies.sort((a, b) => b.points.length - a.points.length)[0];
  const { min, max } = body.box;
  const center: [number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const length = max[0] - min[0];
  const width = max[1] - min[1];
  const height = max[2] - min[2];
  // Silhouette: how much of the plan the shell still covers at every height.
  const bins = 10;
  const profile: Shell['profile'] = [];
  for (let k = 0; k < bins; k++) {
    const t0 = k / bins;
    const t1 = (k + 1) / bins;
    const slice = body.points.filter((p) => {
      const t = (p[2] - min[2]) / height;
      return t >= t0 - 1e-9 && t <= t1 + 1e-9;
    });
    if (!slice.length) continue;
    const a = Math.max(...slice.map((p) => Math.abs(p[0] - center[0]))) / (length / 2);
    const b = Math.max(...slice.map((p) => Math.abs(p[1] - center[1]))) / (width / 2);
    profile.push({ t: (t0 + t1) / 2, a: Math.min(1, a), b: Math.min(1, b) });
  }
  return {
    name: name ?? 'Оболочка',
    center,
    length,
    width,
    height,
    ground: min[2],
    // A membrane tent is white outside and grey inside; grass is dark. Editable in the panel.
    ceiling: 0.5,
    walls: 0.5,
    floor: 0.2,
    profile,
  };
}

/** Height of the shell above a plan point, m — where a floodlight would be hung from. */
export function shellTopAt(shell: Shell, x: number, y: number): number {
  const dx = Math.abs((x - shell.center[0]) / (shell.length / 2));
  const dy = Math.abs((y - shell.center[1]) / (shell.width / 2));
  let t = 1;
  // The shell is widest at the ground: walk up the profile and keep the last ring that still
  // covers the point.
  for (const ring of shell.profile) if (dx <= ring.a + 1e-6 && dy <= ring.b + 1e-6) t = ring.t;
  return shell.ground + shell.height * t;
}
