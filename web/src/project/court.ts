/**
 * A court with walls: the school yard version of a mini-football pitch. The walls close the space,
 * so part of the light comes back from them, and the floodlights hang on the walls instead of
 * standing on masts — there is usually no room for masts in a school yard, and the standard asks
 * that the poles do not stand inside the playing area.
 */
import type { Luminaire, LumType, Project, Shell, Vec3 } from '../model';
import { rotationFrom } from '../calc/orientation';
import { fieldOf, pitchFrame } from './frame';

export interface WallOptions {
  /** Gap between the pitch and the walls, m. */
  setback: number;
  /** Wall height, m. */
  height: number;
  roof: 'open' | 'flat' | 'dome';
  /** Share of the wall area taken by windows, 0…1. */
  glazing: number;
  walls: number;
  ceiling: number;
  floor: number;
}

export const DEFAULT_WALLS: WallOptions = {
  setback: 1.5,
  height: 6,
  roof: 'open',
  glazing: 0,
  // A school fence of profiled sheeting or brick: dark, matte; grass underneath.
  walls: 0.3,
  ceiling: 0.5,
  floor: 0.2,
};

/** Walls that enclose the pitch with the given setback. */
export function wallShell(project: Project, options: Partial<WallOptions> = {}): Shell | undefined {
  const field = fieldOf(project);
  if (!field) return undefined;
  const frame = pitchFrame(field);
  const o = { ...DEFAULT_WALLS, ...options };
  const length = frame.length + 2 * o.setback;
  const width = frame.width + 2 * o.setback;
  return {
    name: o.roof === 'open' ? 'Стены' : o.roof === 'flat' ? 'Навес' : 'Купол',
    center: [field.center[0], field.center[1]],
    length,
    width,
    height: o.height,
    ground: frame.ground,
    roof: o.roof,
    glazing: o.glazing,
    walls: o.walls,
    ceiling: o.ceiling,
    floor: o.floor,
    // A wall is straight all the way up; the dome keeps the silhouette read from the drawing.
    profile: [],
  };
}

/** Puts the walls around the pitch, keeping the luminaires where they are. */
export const withWalls = (project: Project, options: Partial<WallOptions> = {}): Project => {
  const shell = wallShell(project, options);
  return shell ? { ...project, shell } : project;
};

export const withoutWalls = (project: Project): Project => ({ ...project, shell: undefined });

/** Walls the project has, if any. */
export const wallsOf = (project: Project): Shell | undefined =>
  project.shell && (project.shell.roof ?? 'dome') !== 'dome' ? project.shell : undefined;

export interface WallPlacement {
  /** Floodlights on each long wall. */
  long: number;
  /** Floodlights on each short wall (the ones behind the goals). */
  short: number;
  /** Mounting height above the ground, m. */
  height: number;
  type: LumType;
  /** How far across the pitch each lamp looks, as a share of its half width: 0.5 = to the middle. */
  spread?: number;
  /** `across` — светит на противоположную половину, `near` — на свою, широкой заливкой. */
  aim?: 'across' | 'near';
  /** Distance from the wall face to the lamp axis, m. */
  standoff?: number;
}

const RAD = 180 / Math.PI;

/** Rotation that points the lamp axis from `pos` at `target`. */
function lookAt(pos: Vec3, target: Vec3) {
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  const plan = Math.hypot(dx, dy);
  return rotationFrom({ azimuth: plan < 1e-9 ? 0 : Math.atan2(dy, dx) * RAD, tilt: Math.atan2(plan, -dz) * RAD, spin: 0 });
}

/**
 * Floodlights on the walls, aimed at their own sector of the pitch: a lamp on a long wall looks
 * across at the band in front of it, a lamp on a short wall looks down the pitch. No masts.
 */
export function placeOnWalls(project: Project, place: WallPlacement, shell = wallsOf(project)): Project {
  const field = fieldOf(project);
  if (!field || !shell) return project;
  const frame = pitchFrame(field);
  const long = Math.max(0, Math.round(place.long));
  const short = Math.max(0, Math.round(place.short));
  const height = Math.max(1, Math.min(shell.height, place.height));
  const spread = Math.max(0.05, Math.min(1, place.spread ?? 0.55));
  const stand = place.standoff ?? 0.35;
  const half = { u: shell.length / 2, v: shell.width / 2 };
  const lums: Luminaire[] = [];
  const z = frame.ground + height;

  const add = (x: number, y: number, target: Vec3) => {
    const pos: Vec3 = [x, y, z];
    const id = lums.length;
    lums.push({ id, poleId: id, typeId: place.type.id, pos, rot: lookAt(pos, target), flux: place.type.flux, power: place.type.power, factor: 1 });
  };

  // Long walls: `across` lights the opposite half, `near` floods the band in front of the lamp.
  const aim = place.aim ?? 'across';
  const sideSign = aim === 'near' ? 1 : -1;
  const reach = (frame.width / 2) * (aim === 'near' ? 1 - spread : spread);
  for (const side of [-1, 1]) {
    for (let k = 0; k < long; k++) {
      const u = -frame.length / 2 + (frame.length * (k + 0.5)) / long;
      const [x, y] = frame.world(u, side * (half.v - stand));
      const [tx, ty] = frame.world(u * 0.9, sideSign * side * reach);
      add(x, y, [tx, ty, frame.ground]);
    }
  }

  // Short walls: behind the goals, looking down the pitch towards its middle.
  const down = (frame.length / 2) * spread;
  for (const side of [-1, 1]) {
    for (let k = 0; k < short; k++) {
      const v = -frame.width / 2 + (frame.width * (k + 0.5)) / Math.max(1, short);
      const [x, y] = frame.world(side * (half.u - stand), v);
      const [tx, ty] = frame.world(-side * down, v * 0.9);
      add(x, y, [tx, ty, frame.ground]);
    }
  }

  return {
    ...project,
    lums,
    types: project.types.some((t) => t.id === place.type.id) ? project.types : [...project.types, place.type],
  };
}

/** A sensible starting scheme: as many lamps as a school yard usually gets. */
export function usualWalls(project: Project, type: LumType): WallPlacement {
  const field = fieldOf(project);
  const frame = field ? pitchFrame(field) : undefined;
  const shell = wallsOf(project);
  const length = frame?.length ?? 40;
  return {
    long: Math.max(2, Math.round(length / 10)),
    short: 0,
    height: Math.min(shell?.height ?? 6, 6),
    type,
    spread: 0.6,
    aim: 'near',
  };
}

/** Floodlights standing on the walls, not on masts of their own. */
export const onWalls = (project: Project): boolean => {
  const shell = wallsOf(project);
  if (!shell) return false;
  return project.lums.length > 0 && project.lums.every((l) => Math.abs(l.pos[2] - shell.ground) < shell.height + 0.5);
};
