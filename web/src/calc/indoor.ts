/**
 * Light in a room: what the luminaires send straight onto the working plane, plus what the walls,
 * ceiling and floor send back. The reflected part is the usual engineering approximation — the
 * flux that hits the surfaces is spread over the whole enclosure and multiplied by the
 * interreflection sum 1/(1−ρ̄). It is a diffuse, average figure, not a radiosity solution, so the
 * shape of the reflected light is not modelled and no furniture is taken into account.
 */
import type { Area, Project, Room, Vec3 } from '../model';
import { createEvaluator, stats, type Stats } from './illuminance';
import { ceilingPatches, flatCeiling, meanHeight, roofIsFlat, roofOf } from './roof';

export const DEFAULT_ROOM: Room = {
  length: 12,
  width: 8,
  height: 3.2,
  ceiling: 0.7,
  walls: 0.5,
  floor: 0.2,
  plane: 0.8,
};

/**
 * i = A·B / (H·(A+B)) — how much of the light lands on the walls. H is the height of the luminaires
 * above the working plane, not the height of the room: a fixture hanging 0,1 m below the ceiling of a
 * 3,2 m room over a 0,9 m desk gives H = 2,3 m and i = 2,09, not 2,00 (audit, finding 5). A pitched
 * roof makes the room taller on average, so the mean height is used when nothing is hung.
 */
export function roomIndex(room: Room, mount?: number): number {
  const h = Math.max(0.5, (mount ?? meanHeight(room)) - room.plane);
  return (room.length * room.width) / (h * (room.length + room.width));
}

/** The height the luminaires are hung at: the highest one in the room, or the ceiling itself. */
export function mountHeight(project: Project, room: Room): number {
  const heights = project.lums.map((l) => l.pos[2]).filter((z) => Number.isFinite(z));
  return heights.length ? Math.max(...heights) : meanHeight(room);
}

const sum = (a: Float64Array) => a.reduce((s, v) => s + v, 0);

/** Points of a flat rectangle given by its centre and two half-vectors, row-major. */
function surfacePoints(area: Area, nx: number, ny: number): Float64Array {
  const out = new Float64Array(nx * ny * 3);
  let k = 0;
  for (let j = 0; j < ny; j++) {
    const v = -area.height / 2 + ((j + 0.5) * area.height) / ny;
    for (let i = 0; i < nx; i++) {
      const u = -area.width / 2 + ((i + 0.5) * area.width) / nx;
      out[k++] = area.center[0] + area.ax[0] * u + area.ay[0] * v;
      out[k++] = area.center[1] + area.ax[1] * u + area.ay[1] * v;
      out[k++] = area.center[2] + area.ax[2] * u + area.ay[2] * v;
    }
  }
  return out;
}

interface Surface {
  area: Area;
  normal: Vec3;
  /** Reflectance. */
  rho: number;
  kind: 'floor' | 'ceiling' | 'walls';
  /** Sampling of the surface, when a small piece needs fewer points than a whole wall. */
  samples?: [number, number];
}

/** The six faces of the room, inward normals. */
export function roomSurfaces(room: Room): Surface[] {
  const { length: l, width: w, height: h } = room;
  const [cx, cy] = room.center ?? [0, 0];
  const at = (x: number, y: number, z: number): Vec3 => [x + cx, y + cy, z];
  const rect = (center: Vec3, ax: Vec3, ay: Vec3, width: number, height: number): Area => ({
    name: '',
    center,
    ax,
    ay,
    width,
    height,
  });
  const x: Vec3 = [1, 0, 0];
  const y: Vec3 = [0, 1, 0];
  const z: Vec3 = [0, 0, 1];
  // Glass does not send the light back: a window is a hole with a small reflection of its own.
  const glass = Math.min(0.95, Math.max(0, room.glazing ?? 0));
  const wallRho = room.walls * (1 - glass) + 0.08 * glass;
  const walls: Surface[] = [
    { area: rect(at(0, -w / 2, h / 2), x, z, l, h), normal: [0, 1, 0], rho: wallRho, kind: 'walls' },
    { area: rect(at(0, w / 2, h / 2), x, z, l, h), normal: [0, -1, 0], rho: wallRho, kind: 'walls' },
    { area: rect(at(-l / 2, 0, h / 2), y, z, w, h), normal: [1, 0, 0], rho: wallRho, kind: 'walls' },
    { area: rect(at(l / 2, 0, h / 2), y, z, w, h), normal: [-1, 0, 0], rho: wallRho, kind: 'walls' },
  ];
  // A pitched roof: the ceiling is a lattice of flat pieces, each with its own tilt.
  const roof = roofOf(room);
  const pitched = !roofIsFlat(roof);
  const ceiling: Surface[] = room.open
    ? []
    : pitched
      ? ceilingPatches(room).map((p) => ({
          area: p.area,
          normal: p.normal,
          rho: room.ceiling,
          kind: 'ceiling' as const,
          samples: [3, 3] as [number, number],
        }))
      : [{ area: flatCeiling(room).area, normal: [0, 0, -1] as Vec3, rho: room.ceiling, kind: 'ceiling' as const }];

  // The walls above the eaves: the gable triangles of a two-slope roof and the wedges of a shed.
  const above: Surface[] = !pitched || room.open ? [] : gables(room, roof, wallRho, at, rect, x, y);
  return [
    { area: rect(at(0, 0, 0), x, y, l, w), normal: [0, 0, 1], rho: room.floor, kind: 'floor' },
    ...ceiling,
    ...walls,
    ...above,
  ];
}

/**
 * Wall surfaces above the eaves. A two-slope roof leaves two triangles at the gable ends; a shed
 * roof leaves a wedge over the low wall and a triangle over each end. Each is written as a
 * rectangle of the same area: the reflected light is an average figure, the shape itself is drawn
 * in the 3D view.
 */
function gables(
  room: Room,
  roof: { kind: string; rise: number; ridge?: 'x' | 'y' },
  wallRho: number,
  at: (x: number, y: number, z: number) => Vec3,
  rect: (center: Vec3, ax: Vec3, ay: Vec3, width: number, height: number) => Area,
  x: Vec3,
  y: Vec3,
): Surface[] {
  const rise = Math.max(0, roof.rise);
  const l = room.length;
  const w = room.width;
  const alongX = (roof.ridge ?? 'x') === 'x';
  const half = rise / 2;
  const out: Surface[] = [];
  const zc = room.height + rise / 2;
  if (roof.kind === 'gable') {
    // Two triangles of w·rise/2 each, at the ends the ridge points to.
    if (alongX) {
      out.push({ area: rect(at(-l / 2, 0, zc), y, [0, 0, 1], w, half), normal: [1, 0, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
      out.push({ area: rect(at(l / 2, 0, zc), y, [0, 0, 1], w, half), normal: [-1, 0, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
    } else {
      out.push({ area: rect(at(0, -w / 2, zc), x, [0, 0, 1], l, half), normal: [0, 1, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
      out.push({ area: rect(at(0, w / 2, zc), x, [0, 0, 1], l, half), normal: [0, -1, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
    }
  }
  if (roof.kind === 'shed') {
    // The high wall carries a band of the full rise, the two ends carry wedges of half of it.
    if (alongX) {
      out.push({ area: rect(at(0, -w / 2, zc), x, [0, 0, 1], l, rise), normal: [0, 1, 0], rho: wallRho, kind: 'walls', samples: [8, 3] });
      out.push({ area: rect(at(-l / 2, 0, zc), y, [0, 0, 1], w, half), normal: [1, 0, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
      out.push({ area: rect(at(l / 2, 0, zc), y, [0, 0, 1], w, half), normal: [-1, 0, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
    } else {
      out.push({ area: rect(at(-l / 2, 0, zc), y, [0, 0, 1], w, rise), normal: [1, 0, 0], rho: wallRho, kind: 'walls', samples: [8, 3] });
      out.push({ area: rect(at(0, -w / 2, zc), x, [0, 0, 1], l, half), normal: [0, 1, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
      out.push({ area: rect(at(0, w / 2, zc), x, [0, 0, 1], l, half), normal: [0, -1, 0], rho: wallRho, kind: 'walls', samples: [6, 3] });
    }
  }
  return out;
}

export interface RoomLight {
  /** Average illuminance the surfaces send back onto the working plane, lx. */
  indirect: number;
  /** Installed flux after the maintenance factor, lm. */
  flux: number;
  /** Average direct illuminance of the room surfaces, lx. */
  floor: number;
  walls: number;
  ceiling: number;
  /** Share of the flux that lands on the floor directly. */
  utilization: number;
  roomIndex: number;
}

/**
 * The reflected part of the light in a room. Direct illuminance of the working plane is not
 * touched here — it comes from the usual grid calculation.
 */
export function roomLight(project: Project, room: Room): RoomLight | null {
  if (!project.lums.length) return null;
  const surfaces = roomSurfaces(room);
  const flux = project.lums.reduce((s, l) => s + l.flux, 0) * project.maintenance;
  const areas = surfaces.map((s) => s.area.width * s.area.height);
  const total = areas.reduce((s, a) => s + a, 0);
  const lit: number[] = [];
  for (const surface of surfaces) {
    const [nx, ny] = surface.samples ?? (surface.area.height > 0 && surface.area.width > 0 ? [12, 8] : [1, 1]);
    const points = surfacePoints(surface.area, nx, ny);
    const evaluate = createEvaluator(points, surface.normal);
    const values = evaluate(project.lums, project.types, project.maintenance);
    // Perpendicular illuminance × area = lumens falling on the surface.
    const cell = (surface.area.width * surface.area.height) / (nx * ny);
    lit.push(sum(values) * cell);
  }
  const of = (kind: Surface['kind']) =>
    surfaces.map((s, k) => (s.kind === kind ? lit[k] : 0)).reduce((s, v) => s + v, 0);
  const areaOf = (kind: Surface['kind']) =>
    surfaces.map((s, k) => (s.kind === kind ? areas[k] : 0)).reduce((s, v) => s + v, 0);
  const floorFlux = of('floor');
  const ceilingFlux = of('ceiling');
  const wallFlux = of('walls');
  const rho = surfaces.map((s, k) => areas[k] * s.rho);
  const meanRho = rho.reduce((s, v) => s + v, 0) / total;
  const firstBounce = lit.reduce((s, f, k) => s + f * surfaces[k].rho, 0);
  // Flux that leaves through the open top, doors and windows is not sent back.
  const captured = Math.min(1, (floorFlux + ceilingFlux + wallFlux) / Math.max(1e-6, flux));
  const reflected = (firstBounce * captured) / Math.max(0.05, 1 - Math.min(0.95, meanRho));
  return {
    indirect: reflected / total,
    flux,
    floor: floorFlux / Math.max(1e-6, areaOf('floor')),
    ceiling: areaOf('ceiling') ? ceilingFlux / areaOf('ceiling') : 0,
    walls: wallFlux / Math.max(1e-6, areaOf('walls')),
    utilization: floorFlux / Math.max(1e-6, flux),
    roomIndex: roomIndex(room, mountHeight(project, room)),
  };
}

/**
 * The enclosure the light stays in: a room made by hand, or a tent/dome read from the drawing.
 * Open pitches have none, and then only the direct light exists.
 */
export function enclosure(project: Project): Room | undefined {
  if (project.room) return project.room;
  const shell = project.shell;
  if (!shell) return undefined;
  return {
    length: shell.length,
    width: shell.width,
    height: shell.height,
    ceiling: shell.ceiling,
    walls: shell.walls,
    floor: shell.floor,
    // The working plane of a pitch inside a dome is the grass itself.
    plane: 0,
    center: shell.center,
    kind: shell.name,
    open: shell.roof === 'open',
    glazing: shell.glazing ?? 0,
  };
}

/** The same figures with the reflected light added to every point. */
export const withIndirect = (values: Float64Array | number[], indirect: number): Float64Array =>
  Float64Array.from(values, (v) => v + indirect);

export const shiftStats = (s: Stats, add: number): Stats => {
  const min = s.min + add;
  const avg = s.avg + add;
  const max = s.max + add;
  return { avg, min, max, u0: avg ? min / avg : 0, u1: max ? min / max : 0 };
};

/** Stats of the working plane with the reflected light, or the plain direct ones without a room. */
export function gridStats(project: Project, values: Float64Array, room = enclosure(project)): Stats {
  const plain = stats(values);
  if (!room) return plain;
  const light = roomLight(project, room);
  return light ? shiftStats(plain, light.indirect) : plain;
}
