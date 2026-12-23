/**
 * Groups of luminaires: split a scheme into parts, hang a part on a mast, lay it out in a row, a
 * ring, an arc or a grid, and aim every lamp at its own share of the lit area. All functions are
 * pure: they return a new project and never touch the old one.
 */
import { MAX_TILT } from '../calc/limits';
import { aimAt, aimPoint } from '../calc/orientation';
import type { LumGroup, Luminaire, Project, Vec3 } from '../model';
import { aimAtTargets, groundHeight, masts, sitesOf, zoneTargets } from './edit';
import { pitchFrame } from './frame';

/** Colour of a group on the plan, in the order the panel lists the groups. */
export const GROUP_COLORS = ['#63d2ff', '#ffd84d', '#7ef0a8', '#ff9d6b', '#c39bff', '#70e6d6', '#ff7fa8', '#b6e05a'];

export const groupColor = (index: number): string => GROUP_COLORS[((index % GROUP_COLORS.length) + GROUP_COLORS.length) % GROUP_COLORS.length];

export interface GroupView {
  id: string;
  name: string;
  color: string;
  lums: Luminaire[];
  /** Centre of the group in plan, m. */
  x: number;
  y: number;
  /** Height of its highest lamp, m. */
  z: number;
}

const numOf = (id: string) => {
  const n = Number(id.replace(/\D+/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** The groups that actually hold lamps, in a stable order, with the colour the plan paints them. */
export function groupsOf(project: Project): GroupView[] {
  const named = new Map((project.groups ?? []).map((g) => [g.id, g.name]));
  const buckets = new Map<string, Luminaire[]>();
  for (const l of project.lums) {
    if (!l.group) continue;
    const list = buckets.get(l.group);
    if (list) list.push(l);
    else buckets.set(l.group, [l]);
  }
  return [...buckets.keys()]
    .sort((a, b) => numOf(a) - numOf(b) || a.localeCompare(b))
    .map((id, k) => {
      const lums = buckets.get(id)!;
      return {
        id,
        name: named.get(id) ?? `Группа ${numOf(id) || k + 1}`,
        color: groupColor(k),
        lums,
        x: lums.reduce((s, l) => s + l.pos[0], 0) / lums.length,
        y: lums.reduce((s, l) => s + l.pos[1], 0) / lums.length,
        z: Math.max(...lums.map((l) => l.pos[2])),
      };
    });
}

export function groupOf(project: Project, id: string | undefined): GroupView | undefined {
  return id ? groupsOf(project).find((g) => g.id === id) : undefined;
}

/** Lamps of one group or, when no group is named, of the whole project. */
export function idsOf(project: Project, id?: string): number[] {
  return project.lums.filter((l) => !id || l.group === id).map((l) => l.id);
}

/** Hands every lamp the group given by `pick`, and drops the groups that end up empty. */
function assign(project: Project, pick: (l: Luminaire) => string | undefined, groups: LumGroup[]): Project {
  return {
    ...project,
    groups,
    lums: project.lums.map((l) => {
      const group = pick(l);
      if (group === l.group) return l;
      if (group) return { ...l, group };
      const { group: _old, ...rest } = l;
      return rest;
    }),
  };
}

/** One group per mast — the way a floodlight scheme is tuned on site. */
export function splitByMast(project: Project): Project {
  const list: LumGroup[] = [];
  const byPole = new Map<number, string>();
  for (const mast of masts(project)) {
    const id = `g${list.length + 1}`;
    byPole.set(mast.id, id);
    list.push({ id, name: `${project.room ? 'Светильник' : 'Мачта'} ${(project.room ? 'С' : 'М') + (mast.id + 1)}` });
  }
  return assign(project, (l) => byPole.get(l.poleId), list);
}

/** One group per row of ceiling luminaires: the rows a room is actually lit by. */
export function splitByRow(project: Project): Project {
  const rows = [...new Set(project.lums.map((l) => Math.round(l.pos[1] * 2) / 2))].sort((a, b) => a - b);
  const list: LumGroup[] = rows.map((_, k) => ({ id: `g${k + 1}`, name: `Ряд ${k + 1}` }));
  return assign(project, (l) => list[rows.indexOf(Math.round(l.pos[1] * 2) / 2)]?.id, list);
}

/** Four sectors of the lit area, numbered from the near-left corner: the classic four-mast split. */
export function splitBySide(project: Project): Project {
  const area = project.field ?? project.grids[0];
  if (!area) return project;
  const frame = pitchFrame(area);
  const list: LumGroup[] = [1, 2, 3, 4].map((k) => ({ id: `g${k}`, name: `Сектор ${k}` }));
  return assign(
    project,
    (l) => {
      const [u, v] = frame.local(l.pos[0], l.pos[1]);
      // 1 — near-left, 2 — near-right, 3 — far-right, 4 — far-left, as seen from the −v side.
      const k = (u >= 0 ? 0 : 1) + (v >= 0 ? 0 : 2);
      return ['g1', 'g3', 'g2', 'g4'][k];
    },
    list,
  );
}

/** Equal groups of `size` lamps, in the order the lamps are stored: «пачками по четыре». */
export function splitByCount(project: Project, size: number): Project {
  const n = Math.max(1, Math.round(size));
  const ordered = [...project.lums].sort((a, b) => a.poleId - b.poleId || a.id - b.id);
  const count = Math.max(1, Math.ceil(ordered.length / n));
  const list: LumGroup[] = Array.from({ length: count }, (_, k) => ({ id: `g${k + 1}`, name: `Группа ${k + 1}` }));
  const where = new Map<number, string>();
  ordered.forEach((l, k) => where.set(l.id, list[Math.floor(k / n)].id));
  return assign(project, (l) => where.get(l.id), list);
}

export function clearGroups(project: Project): Project {
  return assign(project, () => undefined, []);
}

/**
 * Hangs the given lamps on a mast: they stand in a ring of `arm` radius around its top, each still
 * looking at the point it lit before, so the lighting does not move when the mounting does.
 */
export function attachToMast(project: Project, ids: number[], poleId: number, arm = 1.2): Project {
  const mast = masts(project).find((m) => m.id === poleId);
  const own = new Set(ids);
  const hanging = project.lums.filter((l) => own.has(l.id));
  if (!mast || !hanging.length) return project;
  const ground = groundHeight(project);
  // Keep the order around the pole: a lamp that stood at 2 o'clock stays between 1 and 3.
  const ordered = [...hanging].sort((a, b) => {
    const angle = (l: Luminaire) => Math.atan2(l.pos[1] - mast.y, l.pos[0] - mast.x);
    return angle(a) - angle(b) || a.id - b.id;
  });
  const radius = Math.max(0.2, arm);
  const place = new Map<number, Vec3>();
  ordered.forEach((l, k) => {
    const a = -Math.PI / 2 + (2 * Math.PI * k) / ordered.length;
    place.set(l.id, [mast.x + radius * Math.cos(a), mast.y + radius * Math.sin(a), mast.z]);
  });
  return {
    ...project,
    lums: project.lums.map((l) => {
      const pos = place.get(l.id);
      if (!pos) return l;
      const target = aimPoint(l.pos, l.rot, ground);
      return { ...l, poleId, pos, rot: target ? aimAt(pos, l.rot, target) : l.rot };
    }),
  };
}

/** A pole id no lamp uses yet: taken lamps must not merge with an existing mast by accident. */
const freePole = (project: Project): (() => number) => {
  let next = project.lums.reduce((n, l) => Math.max(n, l.poleId), -1) + 1;
  return () => next++;
};

/** Takes lamps off their masts: each one becomes a mounting point of its own. */
export function detachLums(project: Project, ids: number[]): Project {
  const own = new Set(ids);
  const pole = freePole(project);
  const hanging = new Map<number, number>();
  for (const l of project.lums) hanging.set(l.poleId, (hanging.get(l.poleId) ?? 0) + 1);
  return {
    ...project,
    lums: project.lums.map((l) => {
      if (!own.has(l.id)) return l;
      // A lamp that already stands alone keeps its point; the others get a fresh one.
      return { ...l, poleId: hanging.get(l.poleId) === 1 ? l.poleId : pole() };
    }),
  };
}

/**
 * Automatic aiming: every named lamp is pointed at its own share of the lit area. The shares are
 * cut between all mounting points of the project, so a group aims inside the part it is responsible
 * for instead of flooding the whole pitch from one corner.
 */
export function aimLums(project: Project, ids: number[], maxTilt = MAX_TILT): Project {
  const area = project.field ?? project.grids[0];
  const own = new Set(ids);
  if (!area || !own.size) return project;
  const sites = sitesOf(project.lums);
  const targets = zoneTargets(area, sites, groundHeight(project));
  const aim = new Map<number, Vec3>();
  sites.forEach((site, k) => {
    const mine = site.lums.filter((l) => own.has(l.id));
    mine.forEach((l, j) => {
      const target = targets[k][j];
      if (target) aim.set(l.id, target);
    });
  });
  // An aim set here is the program's: the next mast or a new lamp may cut the shares again.
  return aimAtTargets({ ...project, lums: project.lums.map((l) => (own.has(l.id) ? { ...l, auto: true } : l)) }, aim, maxTilt);
}

/** Aims one group; without an argument, aims everything. */
export const aimGroup = (project: Project, groupId: string, maxTilt = MAX_TILT): Project => aimLums(project, idsOf(project, groupId), maxTilt);
export const aimAll = (project: Project, maxTilt = MAX_TILT): Project => aimLums(project, idsOf(project), maxTilt);

export type LayoutKind = 'line' | 'circle' | 'arc' | 'grid';

export interface Layout {
  /** The line runs along the long side of the area or across it. */
  axis?: 'long' | 'short';
  /** Distance between neighbours, m; 0 or absent fills the area. */
  step?: number;
  /** Radius of the ring or the arc, m; 0 or absent picks one from the area. */
  radius?: number;
  /** How much of a full turn the arc covers, degrees. */
  degrees?: number;
  /** Columns of the grid; 0 or absent picks a square block. */
  cols?: number;
  /** Place the figure around this point instead of the centre of the group. */
  center?: [number, number];
}

const RAD = Math.PI / 180;

/**
 * Puts the lamps of a group into a figure — a row along the length of the area, a ring, an arc or
 * a grid — at the heights they already hang at. A lamp whose mast keeps other lamps outside the
 * group is taken off that mast, so the poles still mean something after the move.
 */
export function layoutGroup(project: Project, groupId: string, kind: LayoutKind, opts: Layout = {}): Project {
  const group = groupOf(project, groupId);
  const area = project.field ?? project.grids[0];
  if (!group || !area || group.lums.length === 0) return project;
  const frame = pitchFrame(area);
  // Work in the frame of the area: u along its long side, v across it.
  const toLocal = (l: Luminaire) => frame.local(l.pos[0], l.pos[1]);
  const toWorld = (u: number, v: number): [number, number] => frame.world(u, v);
  const centre = opts.center ?? [group.x, group.y];
  const [cu, cv] = frame.local(centre[0], centre[1]);
  // Lamps hang on masts around the area as often as inside it, so the figure is not squeezed into
  // the lit rectangle: it is laid out around the centre of the group, wherever that stands.
  const clamp = (u: number, v: number): [number, number] => [u, v];
  const lums = [...group.lums];
  const n = lums.length;
  // A group that stands on one mast is a bunch of lamps at a single point: a figure for it is made
  // at the size of the mast head, not at the size of the pitch, or the row would fly 60 m away.
  const bunch = group.lums.every((l) => Math.hypot(l.pos[0] - group.x, l.pos[1] - group.y) <= 2.5);
  const spots = new Map<number, [number, number]>();

  if (kind === 'line') {
    const along = opts.axis !== 'short';
    const size = along ? frame.length : frame.width;
    const span = opts.step ? Math.abs(opts.step) * (n - 1) : bunch ? Math.max(1, 1.3 * (n - 1)) : size * 0.8;
    const gap = n > 1 ? span / (n - 1) : 0;
    // In the order they already stand along the line, so a row is never shuffled by a redraw.
    const ordered = [...lums].sort((a, b) => {
      const [ua, va] = toLocal(a);
      const [ub, vb] = toLocal(b);
      return (along ? ua - ub : va - vb) || a.id - b.id;
    });
    ordered.forEach((l, k) => {
      const t = (k - (n - 1) / 2) * gap;
      spots.set(l.id, clamp(along ? cu + t : cu, along ? cv : cv + t));
    });
  } else if (kind === 'circle' || kind === 'arc') {
    // A ring around the area is laid outside it, where masts stand; a ring around a group of lamps
    // stays the size of that group.
    const aroundArea = !!opts.center && Math.hypot(opts.center[0] - area.center[0], opts.center[1] - area.center[1]) < 1e-6;
    const radius =
      opts.radius && opts.radius > 0
        ? opts.radius
        : Math.max(1, aroundArea ? 0.6 * frame.length : bunch ? 0.4 * Math.sqrt(n) : 0.32 * Math.min(frame.length, frame.width));
    const sweep = kind === 'circle' ? 360 : Math.max(1, Math.abs(opts.degrees ?? 180));
    // Start from the mean direction of the group so the ring does not spin between two layouts.
    const angles = lums.map((l) => {
      const [u, v] = toLocal(l);
      return Math.atan2(v - cv, u - cu) / RAD;
    });
    const mean = angles.reduce((s, a) => s + a, 0) / Math.max(1, angles.length);
    const start = kind === 'circle' ? -90 : mean - sweep / 2;
    const ordered = [...lums].sort((a, b) => {
      const [ua, va] = toLocal(a);
      const [ub, vb] = toLocal(b);
      return Math.atan2(va - cv, ua - cu) - Math.atan2(vb - cv, ub - cu) || a.id - b.id;
    });
    ordered.forEach((l, k) => {
      const a = (start + (sweep * k) / n) * RAD;
      spots.set(l.id, clamp(cu + radius * Math.cos(a), cv + radius * Math.sin(a)));
    });
  } else {
    const cols = Math.max(1, Math.min(n, Math.round(opts.cols || Math.ceil(Math.sqrt(n)))));
    const rows = Math.ceil(n / cols);
    const step =
      opts.step && opts.step > 0
        ? opts.step
        : bunch
          ? 1.3
          : Math.min((frame.length * 0.8) / cols, (frame.width * 0.8) / Math.max(1, rows));
    const ordered = [...lums].sort((a, b) => {
      const [ua, va] = toLocal(a);
      const [ub, vb] = toLocal(b);
      return va - vb || ua - ub || a.id - b.id;
    });
    ordered.forEach((l, k) => {
      const row = Math.floor(k / cols);
      const col = k % cols;
      spots.set(l.id, clamp(cu + (col - (cols - 1) / 2) * step, cv + (row - (rows - 1) / 2) * step));
    });
  }

  // A mast stays a mast only when all its lamps travel together.
  const count = new Map<number, number>();
  for (const l of project.lums) count.set(l.poleId, (count.get(l.poleId) ?? 0) + 1);
  const inGroup = new Map<number, number>();
  for (const l of group.lums) inGroup.set(l.poleId, (inGroup.get(l.poleId) ?? 0) + 1);
  const ground = groundHeight(project);
  const pole = freePole(project);
  return {
    ...project,
    lums: project.lums.map((l) => {
      const spot = spots.get(l.id);
      if (!spot) return l;
      const [x, y] = toWorld(spot[0], spot[1]);
      const pos: Vec3 = [x, y, l.pos[2]];
      const target = aimPoint(l.pos, l.rot, ground);
      const poleId = count.get(l.poleId) === inGroup.get(l.poleId) ? l.poleId : pole();
      return { ...l, pos, poleId, rot: target ? aimAt(pos, l.rot, target) : l.rot };
    }),
  };
}
