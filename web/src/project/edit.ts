/** Immutable editing operations. Untouched luminaires keep their identity (and cached results). */
import { AIM_REACH, MAX_TILT } from '../calc/limits';
import { aimAt, aimPoint, orientationOf, rotationFrom } from '../calc/orientation';
import type { Area, Grid, LumType, Luminaire, Project, Vec3 } from '../model';
import { fieldOf, pitchFrame, plainField } from './frame';

export interface Mast {
  id: number;
  /** The mast is planted: its point no longer moves, the floodlights on it still do. */
  fixed: boolean;
  x: number;
  y: number;
  z: number;
  lums: Luminaire[];
}

export function masts(project: Project): Mast[] {
  const groups = new Map<number, Luminaire[]>();
  for (const l of project.lums) (groups.get(l.poleId) ?? groups.set(l.poleId, []).get(l.poleId)!).push(l);
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([id, lums]) => ({
      id,
      fixed: lums.some((l) => l.fixed),
      x: lums.reduce((s, l) => s + l.pos[0], 0) / lums.length,
      y: lums.reduce((s, l) => s + l.pos[1], 0) / lums.length,
      z: Math.max(...lums.map((l) => l.pos[2])),
      lums,
    }));
}

const nextId = (project: Project) => project.lums.reduce((n, l) => Math.max(n, l.id + 1), 0);
const nextPole = (project: Project) => project.lums.reduce((n, l) => Math.max(n, l.poleId + 1), 0);
export const groundHeight = (project: Project) => project.field?.center[2] ?? 0;

const mapLums = (project: Project, fn: (l: Luminaire) => Luminaire): Project => ({ ...project, lums: project.lums.map(fn) });

export function aimLum(project: Project, id: number, x: number, y: number): Project {
  const z = groundHeight(project);
  // Aimed by hand: from now on the spread leaves this lamp alone.
  return mapLums(project, (l) => (l.id === id ? { ...l, rot: aimAt(l.pos, l.rot, [x, y, z]), auto: false } : l));
}

/** Moves a mast, re-aiming its luminaires so that every aim point stays where it was. */
export function moveMast(project: Project, poleId: number, to: { x?: number; y?: number; z?: number }): Project {
  const mast = masts(project).find((m) => m.id === poleId);
  // A planted mast stands where the drawing put it: the panel and the arrow keys respect the lock,
  // so a storm of stray clicks cannot shift a pole that has already been set out on site.
  if (!mast || mast.fixed) return project;
  const d: Vec3 = [(to.x ?? mast.x) - mast.x, (to.y ?? mast.y) - mast.y, (to.z ?? mast.z) - mast.z];
  const ground = groundHeight(project);
  return mapLums(project, (l) => {
    if (l.poleId !== poleId) return l;
    const pos: Vec3 = [l.pos[0] + d[0], l.pos[1] + d[1], l.pos[2] + d[2]];
    const target = aimPoint(l.pos, l.rot, ground);
    return { ...l, pos, rot: target ? aimAt(pos, l.rot, target) : l.rot };
  });
}

/**
 * Moves several masts rigidly: each goes where it is told, and every aim point stays where it was.
 * Dragging one mast with the link on sends the whole group through here, so the layout keeps its
 * shape — that is how a row of masts is shifted half a metre without re-aiming eight floodlights.
 */
export function moveMasts(project: Project, to: { id: number; x: number; y: number }[]): Project {
  if (!to.length) return project;
  // A linked drag carries the free masts and leaves the planted ones: the lock outranks the link.
  const target = new Map(to.filter((t) => !masts(project).find((m) => m.id === t.id)?.fixed).map((t) => [t.id, t]));
  const before = new Map(masts(project).map((m) => [m.id, m]));
  const ground = groundHeight(project);
  return mapLums(project, (l) => {
    const where = target.get(l.poleId);
    const was = before.get(l.poleId);
    if (!where || !was) return l;
    const pos: Vec3 = [l.pos[0] + where.x - was.x, l.pos[1] + where.y - was.y, l.pos[2]];
    const aim = aimPoint(l.pos, l.rot, ground);
    return { ...l, pos, rot: aim ? aimAt(pos, l.rot, aim) : l.rot };
  });
}

export function setType(project: Project, id: number, type: LumType): Project {
  return mapLums(project, (l) => (l.id === id ? { ...l, typeId: type.id, flux: type.flux, power: type.power, factor: 1 } : l));
}

export function setMastType(project: Project, poleId: number, type: LumType): Project {
  return mapLums(project, (l) => (l.poleId === poleId ? { ...l, typeId: type.id, flux: type.flux, power: type.power, factor: 1 } : l));
}

/** The emergency share of one mast: 0 turns its lamps off in an emergency, undefined uses the project's. */
export function setMastEmergency(project: Project, poleId: number, share: number | undefined): Project {
  return mapLums(project, (l) => (l.poleId === poleId ? { ...l, emergency: share } : l));
}

/** The emergency share of the whole project; a lamp that has its own keeps it. */
export function setEmergencyShare(project: Project, share: number): Project {
  return { ...project, emergencyShare: Math.min(1, Math.max(0, share)) };
}

export function removeLum(project: Project, id: number): Project {
  // Fewer lamps on a mast means wider beams from the rest: the shares of the pitch are cut anew.
  return reaimAuto({ ...project, lums: project.lums.filter((l) => l.id !== id) });
}

export function addLum(project: Project, poleId: number): Project {
  const mine = project.lums.filter((l) => l.poleId === poleId);
  const last = mine[mine.length - 1];
  if (!last) return project;
  // The new lamp joins the mast it is hung on, plane and group included.
  return reaimAuto({ ...project, lums: [...project.lums, { ...last, id: nextId(project), auto: true }] });
}

/** Plants a mast on its point, or releases it: a planted mast keeps its place and only its lamps move. */
export function setMastFixed(project: Project, poleId: number, fixed: boolean): Project {
  return mapLums(project, (l) => (l.poleId === poleId ? { ...l, fixed: fixed || undefined } : l));
}

/** The mast is planted: the first lamp of the pole says it for all of them. */
export const mastFixed = (project: Project, poleId: number): boolean =>
  project.lums.find((l) => l.poleId === poleId)?.fixed === true;

/** How many masts of the project are planted — the panel says it in one line. */
export const fixedMasts = (project: Project): number => masts(project).filter((m) => m.fixed).length;

/**
 * Binds a mast to a calculation plane, or unbinds it with `undefined`: a mast that is bound travels
 * with its plane (see `movePlane` in project/planes), one that is not stays where it stands.
 */
export function setMastPlane(project: Project, poleId: number, plane: string | undefined): Project {
  return mapLums(project, (l) => (l.poleId === poleId ? { ...l, plane } : l));
}

/** The plane a mast belongs to, if any: the first lamp of the pole says it for all of them. */
export const planeOfMast = (project: Project, poleId: number): string | undefined =>
  project.lums.find((l) => l.poleId === poleId)?.plane;

/** The masts standing on a plane, in pitch coordinates. */
export const mastsOnPlane = (project: Project, plane: string) => masts(project).filter((m) => m.lums[0]?.plane === plane);

export function removeMast(project: Project, poleId: number): Project {
  // The masts that stay take over the pitch the removed one used to light.
  return reaimAuto({ ...project, lums: project.lums.filter((l) => l.poleId !== poleId) });
}

export function duplicateMast(project: Project, poleId: number): { project: Project; poleId: number } {
  const mine = project.lums.filter((l) => l.poleId === poleId);
  const pole = nextPole(project);
  let id = nextId(project);
  // A copy is a new object: it stands free, even if its original was planted.
  const copies = mine.map((l): Luminaire => ({ ...l, id: id++, poleId: pole, pos: [l.pos[0] + 5, l.pos[1] + 5, l.pos[2]], auto: false, fixed: undefined }));
  return { project: { ...project, lums: [...project.lums, ...copies] }, poleId: pole };
}

/** A copy of a mast on the other side of the pitch: across its long axis or across the halfway line. */
export function mirrorMast(project: Project, poleId: number, across: 'touchline' | 'halfway'): { project: Project; poleId: number } {
  const field = fieldOf(project);
  if (!field) return { project, poleId };
  const frame = pitchFrame(field);
  const flip = (x: number, y: number): [number, number] => {
    const [u, v] = frame.local(x, y);
    return across === 'touchline' ? frame.world(u, -v) : frame.world(-u, v);
  };
  const pole = nextPole(project);
  let id = nextId(project);
  const copies = project.lums
    .filter((l) => l.poleId === poleId)
    .map((l): Luminaire => {
      const pos: Vec3 = [...flip(l.pos[0], l.pos[1]), l.pos[2]];
      const target = aimPoint(l.pos, l.rot, frame.ground);
      const rot = target ? aimAt(pos, l.rot, [...flip(target[0], target[1]), frame.ground]) : l.rot;
      // Mirroring also reverses the luminaire's turn about its own axis.
      const aim = orientationOf(rot);
      // The mirrored mast is a new one and stands free, like any other copy.
      return { ...l, id: id++, poleId: pole, pos, rot: rotationFrom({ ...aim, spin: -orientationOf(l.rot).spin }), auto: false, fixed: undefined };
    });
  return { project: { ...project, lums: [...project.lums, ...copies] }, poleId: pole };
}

/**
 * Mirrors a mast's aims in place: the lamps stay on the same pole and look at the mirrored points.
 * Use it when a mast has been moved to the other side and its aims still point at the old half.
 */
export function mirrorAims(project: Project, poleId: number, across: 'touchline' | 'halfway'): Project {
  const field = fieldOf(project);
  if (!field) return project;
  const frame = pitchFrame(field);
  return mapLums(project, (l) => {
    if (l.poleId !== poleId) return l;
    const target = aimPoint(l.pos, l.rot, frame.ground);
    if (!target) return l;
    const [u, v] = frame.local(target[0], target[1]);
    const [x, y] = across === 'touchline' ? frame.world(u, -v) : frame.world(-u, v);
    const rot = aimAt(l.pos, l.rot, [x, y, frame.ground]);
    return { ...l, rot: rotationFrom({ ...orientationOf(rot), spin: -orientationOf(l.rot).spin }) };
  });
}

/**
 * Mirrors the whole installation: every mast is copied to the other side with its aims mirrored,
 * so a symmetric scheme is built from the masts already tuned by hand instead of laying it out again.
 */
export function mirrorLayout(project: Project, across: 'touchline' | 'halfway'): Project {
  const poles = masts(project).map((m) => m.id);
  let out = project;
  for (const pole of poles) out = mirrorMast(out, pole, across).project;
  return out;
}

/**
 * The masts a stand hides: they stand behind a stand and their heads are below its canopy, so part
 * of their light never reaches the pitch. Returns the numbers for the panel and the report.
 */
export function mastsBelowRoof(project: Project): { id: number; top: number }[] {
  if (!project.stands?.length) return [];
  const field = fieldOf(project);
  if (!field) return [];
  const frame = pitchFrame(field);
  const out: { id: number; top: number }[] = [];
  for (const m of masts(project)) {
    const [u, v] = frame.local(m.x, m.y);
    for (const s of project.stands) {
      const along = s.side === 'north' || s.side === 'south';
      const sign = s.side === 'north' || s.side === 'east' ? 1 : -1;
      const reach = (along ? frame.width : frame.length) / 2;
      const outFrom = Math.abs(along ? v : u) - reach;
      const depth = s.rows * s.rowDepth;
      if (Math.sign(along ? v : u) !== sign) continue;
      if (Math.abs(along ? u : v) > s.length / 2) continue;
      // Behind the stand, and lower than the canopy the light has to clear.
      const behind = outFrom > s.distance + depth - 0.5;
      const top = s.front + s.rows * s.rise;
      const roof = s.roof ?? top;
      if (behind && m.z - groundHeight(project) < roof + 1) out.push({ id: m.id + 1, top: roof });
    }
  }
  return out;
}

export function addMast(project: Project, x: number, y: number, z: number, type: LumType, count: number, plane?: string) {
  const poleId = nextPole(project);
  const id = nextId(project);
  const rot = rotationFrom({ azimuth: 0, tilt: 45, spin: 0 });
  const lums: Luminaire[] = Array.from({ length: count }, (_, k) => ({
    id: id + k,
    poleId,
    typeId: type.id,
    pos: [x, y, z],
    rot,
    flux: type.flux,
    power: type.power,
    factor: 1,
    ...(plane ? { plane } : {}),
  }));
  // A new mast takes its share of the pitch, so every aim the program set earlier is cut again —
  // otherwise the first mast keeps flooding the whole field and the light ends up in hot spots.
  const added = { ...project, lums: [...project.lums, ...lums.map((l) => ({ ...l, auto: true }))] };
  // The new mast takes its share, and the masts that were here before give way: without this the
  // first mast keeps its whole-field spread and the scheme ends in hot spots.
  return { project: reaimAuto(spreadAims(added, poleId)), poleId };
}

/** A mounting point of the scheme and how many luminaires hang on it. */
export interface Site {
  x: number;
  y: number;
  count: number;
}

/**
 * The lit area cut between mounting points: every sample of the plane belongs to the point nearest
 * to it, so a corner mast gets a quarter, a mast on the touchline gets the band it faces, and a
 * mast beside a curve gets its share of the ring. Returns the aim points of each site's lamps.
 */
export function zoneTargets(area: Area, sites: Site[], z: number): Vec3[][] {
  // Work in the area's own axes: u along `ax`, v along `ay`.
  const local = (x: number, y: number): [number, number] => [
    (x - area.center[0]) * area.ax[0] + (y - area.center[1]) * area.ax[1],
    (x - area.center[0]) * area.ay[0] + (y - area.center[1]) * area.ay[1],
  ];
  const world = (u: number, v: number): [number, number] => [
    area.center[0] + area.ax[0] * u + area.ay[0] * v,
    area.center[1] + area.ax[1] * u + area.ay[1] * v,
  ];
  const nx = 14;
  const ny = 10;
  const bounds = sites.map(() => ({ u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity }));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const pu = (i / nx - 0.5) * area.width;
      const pv = (j / ny - 0.5) * area.height;
      const [x, y] = world(pu, pv);
      let best = -1;
      let bestD = Infinity;
      sites.forEach((site, k) => {
        const d = Math.hypot(x - site.x, y - site.y);
        // Strictly nearer only: two masts at the same spot share the samples between them.
        if (d < bestD - 1e-9) {
          bestD = d;
          best = k;
        }
      });
      if (best < 0) continue;
      const box = bounds[best];
      box.u0 = Math.min(box.u0, pu);
      box.u1 = Math.max(box.u1, pu);
      box.v0 = Math.min(box.v0, pv);
      box.v1 = Math.max(box.v1, pv);
    }
  }
  return sites.map((site, k) => {
    const n = site.count;
    const box = bounds[k];
    if (!n || !Number.isFinite(box.u0)) {
      // A site that owns no sample still gets a point, the nearest one of the area: a lamp that
      // stands outside the pitch aims at its edge instead of at the grass beside it.
      const [u, v] = local(site.x, site.y);
      const [x, y] = world(
        Math.max(-area.width / 2, Math.min(area.width / 2, u)),
        Math.max(-area.height / 2, Math.min(area.height / 2, v)),
      );
      return Array.from({ length: n }, () => [x, y, z] as Vec3);
    }
    const w = Math.max(1, box.u1 - box.u0);
    const h = Math.max(1, box.v1 - box.v0);
    const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * w) / h))));
    const rows = Math.ceil(n / cols);
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / cols);
      const inRow = row === rows - 1 ? n - cols * (rows - 1) : cols;
      const pu = box.u0 + (((i % cols) + 0.5) / inRow) * w;
      const pv = box.v0 + ((row + 0.5) / rows) * h;
      const [x, y] = world(pu, pv);
      return [x, y, z] as Vec3;
    });
  });
}

/**
 * Aims the lamps at the given points, keeping the two limits of the trade: the beam is not laid
 * flatter than `maxTilt` from the vertical, and its aim point is not carried further than
 * `AIM_REACH` mounting heights — past that the light grazes the pitch, glares and never lands on it.
 */
export function aimAtTargets(project: Project, targets: Map<number, Vec3>, maxTilt = MAX_TILT): Project {
  const ground = groundHeight(project);
  return mapLums(project, (l) => {
    const t = targets.get(l.id);
    if (!t) return l;
    // A target further than the reach allows is pulled in along the same line: the azimuth, and so
    // the share of the pitch the lamp covers, stays; only the grazing tail of the beam is cut off.
    const dx = t[0] - l.pos[0];
    const dy = t[1] - l.pos[1];
    const reach = Math.hypot(dx, dy);
    const allowed = AIM_REACH * Math.max(0.5, l.pos[2] - ground);
    const pull = reach > allowed && reach > 1e-6 ? allowed / reach : 1;
    const target: Vec3 = [l.pos[0] + dx * pull, l.pos[1] + dy * pull, ground];
    const rot = aimAt(l.pos, l.rot, target);
    // A fitting is not aimed shallower than the trade allows: past `maxTilt` from the vertical the
    // light grazes the pitch and goes into people's eyes instead of onto the grass.
    const aim = orientationOf(rot);
    return { ...l, rot: aim.tilt > maxTilt ? rotationFrom({ ...aim, tilt: maxTilt }) : rot };
  });
}

/** The mounting points of the given lamps: lamps hung on one mast share a point. */
export function sitesOf(lums: Luminaire[]): (Site & { lums: Luminaire[] })[] {
  const map = new Map<string, Site & { lums: Luminaire[] }>();
  for (const l of lums) {
    const key = `${Math.round(l.pos[0] * 10)}:${Math.round(l.pos[1] * 10)}`;
    const site = map.get(key);
    if (site) {
      site.count++;
      site.lums.push(l);
    } else map.set(key, { x: l.pos[0], y: l.pos[1], count: 1, lums: [l] });
  }
  return [...map.values()];
}

/**
 * Spreads a mast's aim points over the part of the field that is nearer to it than to any other
 * mast. Four corner masts end up with a quarter each — the old rule — while masts along the
 * touchlines or a ring around a track get the band they actually face, so no part of the field is
 * left to a mast that cannot see it.
 */
export function spreadAims(project: Project, poleId: number, maxTilt = MAX_TILT): Project {
  const area: Area | undefined = project.field ?? project.grids[0];
  const all = masts(project);
  const mast = all.find((m) => m.id === poleId);
  if (!area || !mast) return project;
  const targets = zoneTargets(
    area,
    all.map((m) => ({ x: m.x, y: m.y, count: m.id === poleId ? m.lums.length : 0 })),
    groundHeight(project),
  )[all.indexOf(mast)];
  const map = new Map<number, Vec3>();
  mast.lums.forEach((l, k) => {
    if (targets[k]) map.set(l.id, targets[k]);
  });
  // The aim written here is the program's, so it may be cut again when the scheme changes.
  return aimAtTargets({ ...project, lums: project.lums.map((l) => (l.poleId === poleId ? { ...l, auto: true } : l)) }, map, maxTilt);
}

/**
 * Cuts the pitch between the masts that stand now and re-aims every lamp the program aimed. A lamp
 * the user aimed by hand keeps its point: `auto === false` is the mark of a deliberate aim.
 */
export function reaimAuto(project: Project, maxTilt = MAX_TILT): Project {
  const area: Area | undefined = project.field ?? project.grids[0];
  const all = masts(project);
  // One mast left takes the whole field back: the shares are cut between the points that stand now.
  if (!area || !all.length) return project;
  const targets = zoneTargets(
    area,
    all.map((m) => ({ x: m.x, y: m.y, count: m.lums.length })),
    groundHeight(project),
  );
  const map = new Map<number, Vec3>();
  all.forEach((m, k) => {
    m.lums.forEach((l, j) => {
      const target = targets[k]?.[j];
      // Only what the program aimed itself: an imported scheme or a hand-aimed beam keeps its aim.
      if (target && l.auto === true) map.set(l.id, target);
    });
  });
  if (!map.size) return project;
  return aimAtTargets(project, map, maxTilt);
}

/** The number of calculation points EN 12193 asks for along each side: 21 × 13 on a 105 × 68 pitch. */
export function gridSize(length: number, width: number): [number, number] {
  const step = 0.2 * 5 ** Math.log10(Math.max(length, width));
  const odd = (v: number) => Math.max(5, 2 * Math.round((v - 1) / 2) + 1);
  return [odd(length / step), odd(width / step)];
}

/** An empty football pitch centred on the origin with its calculation grid. */
export function newProject(length: number, width: number, types: LumType[]): Project {
  const area = plainField(length, width);
  const [nx, ny] = gridSize(length, width);
  // The nodes of a sports grid sit on its edges (EN 12193 §3.3): the corners are measured too.
  const grid: Grid = { ...area, id: 'g0', name: 'Расчётный растр (PA)', nx, ny, metric: 'nodes' };
  // A new pitch is checked by the club-level norm of EN 12193 until the user picks another: an empty
  // «не проверять» left a newcomer without a single verdict after the first mast.
  return { format: 'dlx-web/1', name: 'Новый проект', source: '', maintenance: 0.8, types, lums: [], grids: [grid], field: area, warnings: [], standard: 'en2' };
}
