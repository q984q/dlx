/**
 * Roofs of rooms: flat, one slope, two slopes, four slopes and a barrel vault.
 *
 * The ceiling of a room is a height field H(x, y): the walls stand up to `room.height`, and the
 * roof rises above them by `rise` at the ridge. Everything else — the reflected light, the room
 * index, the hanging of the luminaires, the 3D view — reads the same field, so the picture and the
 * numbers cannot disagree.
 */
import type { Area, Room, Roof, RoofKind, Vec3 } from '../model';

export const ROOFS: { id: RoofKind; name: string; hint: string }[] = [
  { id: 'flat', name: 'Плоская', hint: 'потолок на высоте стен' },
  { id: 'shed', name: 'Односкатная', hint: 'один скат: одна стена выше другой' },
  { id: 'gable', name: 'Двускатная', hint: 'конёк по центру, два ската и два фронтона' },
  { id: 'hip', name: 'Четырёхскатная', hint: 'скаты со всех сторон, конёк короче помещения' },
  { id: 'vault', name: 'Свод', hint: 'арочный потолок, цилиндрический' },
];

export const roofOf = (room: Room): Roof => room.roof ?? { kind: 'flat', rise: 0, ridge: 'x' };

/** A roof that changes the shape at all: a flat one is the plain box. */
export const roofIsFlat = (roof: Roof) => roof.kind === 'flat' || roof.rise < 0.02;

/** Which way the ridge runs: along the length (x) or across the width (y). */
export const ridgeAlongX = (roof: Roof) => (roof.ridge ?? 'x') === 'x';

/**
 * The ceiling height above the floor at a point of the room. `x` and `y` are in the project
 * coordinates; the room may be moved away from the origin.
 */
export function roofHeightAt(room: Room, x: number, y: number): number {
  const [cx, cy] = room.center ?? [0, 0];
  return roofHeightLocal(room, x - cx, y - cy);
}

/** The same, in the room's own coordinates: the centre of the floor is (0, 0). */
export function roofHeightLocal(room: Room, x: number, y: number): number {
  const roof = roofOf(room);
  if (roofIsFlat(roof)) return room.height;
  const l = Math.max(0.5, room.length);
  const w = Math.max(0.5, room.width);
  const alongX = ridgeAlongX(roof);
  // Distance to the ridge line, 0 at the ridge and 1 at the eaves.
  const toRidge = alongX ? Math.min(1, Math.abs(y) / (w / 2)) : Math.min(1, Math.abs(x) / (l / 2));
  // Distance to the nearest end, 0 in the middle and 1 at the gable.
  const toEnd = alongX ? Math.min(1, Math.abs(x) / (l / 2)) : Math.min(1, Math.abs(y) / (w / 2));
  const rise = Math.max(0, roof.rise);
  switch (roof.kind) {
    case 'shed': {
      // High on one side, low on the other: the rise is spread over the whole span.
      const t = alongX ? 0.5 - y / w : 0.5 - x / l;
      return room.height + rise * Math.max(0, Math.min(1, t));
    }
    case 'gable':
      return room.height + rise * (1 - toRidge);
    case 'hip':
      return room.height + rise * Math.max(0, Math.min(1 - toRidge, 1 - toEnd));
    case 'vault':
      return room.height + rise * Math.sqrt(Math.max(0, 1 - toRidge * toRidge));
    default:
      return room.height;
  }
}

/** Half of the span a symmetric roof rises over; the whole span for a shed roof. */
export function slopeBase(room: Room): number {
  const roof = roofOf(room);
  const span = ridgeAlongX(roof) ? room.width : room.length;
  return roof.kind === 'shed' ? span : span / 2;
}

/** The steepest slope of the roof, in degrees: what a roofer would call the pitch. */
export function roofAngle(room: Room): number {
  const roof = roofOf(room);
  if (roofIsFlat(roof)) return 0;
  return (Math.atan(Math.max(0, roof.rise) / Math.max(0.1, slopeBase(room))) * 180) / Math.PI;
}

/** The rise that gives this pitch on the main slope, m. */
export function riseForAngle(room: Room, degrees: number): number {
  return Math.max(0, slopeBase(room) * Math.tan((Math.max(0, Math.min(80, degrees)) * Math.PI) / 180));
}

/** Mean ceiling height, m: the height the room index and the volume are written with. */
export function meanHeight(room: Room): number {
  const roof = roofOf(room);
  if (roofIsFlat(roof)) return room.height;
  const n = 24;
  let sum = 0;
  for (let j = 0; j < n; j++) {
    const y = -room.width / 2 + (room.width * (j + 0.5)) / n;
    for (let i = 0; i < n; i++) {
      const x = -room.length / 2 + (room.length * (i + 0.5)) / n;
      sum += roofHeightLocal(room, x, y);
    }
  }
  return sum / (n * n);
}

/** Volume under the roof, m³. */
export const roofVolume = (room: Room) => room.length * room.width * meanHeight(room);

/** Surface of the ceiling, m² — more than the floor once the roof is pitched. */
export function ceilingArea(room: Room): number {
  const roof = roofOf(room);
  if (roofIsFlat(roof)) return room.length * room.width;
  const n = 16;
  let area = 0;
  for (let j = 0; j < n; j++) {
    const y = -room.width / 2 + (room.width * (j + 0.5)) / n;
    for (let i = 0; i < n; i++) {
      const x = -room.length / 2 + (room.length * (i + 0.5)) / n;
      const d = 0.05;
      const gx = (roofHeightLocal(room, x + d, y) - roofHeightLocal(room, x - d, y)) / (2 * d);
      const gy = (roofHeightLocal(room, x, y + d) - roofHeightLocal(room, x, y - d)) / (2 * d);
      area += Math.sqrt(1 + gx * gx + gy * gy) * (room.length / n) * (room.width / n);
    }
  }
  return area;
}

/** One flat piece of the ceiling: a rectangle in space with the normal pointing into the room. */
export interface Patch {
  area: Area;
  normal: Vec3;
}

const norm = (v: Vec3): Vec3 => {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
};
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/**
 * The pitched ceiling as a lattice of flat pieces: `nx × ny` quads, each a rectangle with its own
 * area and normal. A vault is a curved surface, so a handful of flat pieces is an approximation of
 * the shape — the reflected light is an average figure anyway.
 */
export function ceilingPatches(room: Room, nx = 12, ny = 8): Patch[] {
  const [cx, cy] = room.center ?? [0, 0];
  const dx = room.length / nx;
  const dy = room.width / ny;
  const at = (i: number, j: number): Vec3 => {
    const x = -room.length / 2 + i * dx;
    const y = -room.width / 2 + j * dy;
    return [cx + x, cy + y, roofHeightLocal(room, x, y)];
  };
  const patches: Patch[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      const center: Vec3 = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4];
      const e1 = sub(c, a); // diagonal a → c
      const e2 = sub(b, d); // diagonal b → d
      const normal = norm(cross(e2, e1));
      // The normal must look down into the room, not out to the sky.
      const inward: Vec3 = normal[2] > 0 ? [-normal[0], -normal[1], -normal[2]] : normal;
      const ax = norm(sub(b, a));
      const ay = norm(sub(d, a));
      patches.push({
        area: {
          name: '',
          center,
          ax,
          ay,
          width: Math.hypot(...sub(b, a)),
          height: Math.hypot(...sub(d, a)),
        },
        normal: inward,
      });
    }
  }
  return patches;
}

/** The flat ceiling of a plain box, exactly as it was before roofs existed. */
export function flatCeiling(room: Room): Patch {
  const [cx, cy] = room.center ?? [0, 0];
  return {
    area: { name: '', center: [cx, cy, room.height], ax: [1, 0, 0], ay: [0, 1, 0], width: room.length, height: room.width },
    normal: [0, 0, -1],
  };
}

const num = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/** One line for the panel, the plan and the report: which roof and how steep. */
export function roofLabel(room: Room): string {
  const roof = roofOf(room);
  if (roofIsFlat(roof)) return 'плоская';
  const name = ROOFS.find((r) => r.id === roof.kind)?.name.toLowerCase() ?? 'крыша';
  const dir = (roof.ridge ?? 'x') === 'x' ? 'вдоль длины' : 'поперёк';
  const rise = `+${num(roof.rise)} м (${Math.round(roofAngle(room))}°)`;
  // Only a two- or four-slope roof has a ridge; a shed is high on one wall, a vault is an arch.
  if (roof.kind === 'shed') return `${name}, высокая стена ${rise}, ${dir}`;
  if (roof.kind === 'vault') return `${name}, подъём ${rise}, ${dir}`;
  return `${name}, конёк ${rise}, ${dir}`;
}
