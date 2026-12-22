/**
 * The lighting recommendation: tries mast plans and floodlights, lets the solver aim them, and
 * keeps the cheapest solutions that pass every calculated requirement of the chosen standard.
 * Every option is re-checked with the same calculation the rest of the app shows.
 */
import { checkStandard, passes, type Check, type Figures } from '../calc/check';
import { figuresFor } from '../calc/figures';
import { intensityTowards, toSource, type Source } from '../calc/illuminance';
import { blockerFor, type Blocker } from '../calc/occlusion';
import { rotationFrom } from '../calc/orientation';
import { mainGrid, planeNormal, planePoints } from '../calc/planes';
import { standardFor, type Standard } from '../calc/standards';
import type { CustomNorm, Grid, LumType, Luminaire, Project, Side, Stand } from '../model';
import { masts as mastsOf } from '../project/edit';
import { fieldOf, pitchFrame, type Frame } from '../project/frame';
import { layouts, SCHEME_NAMES, type Layout, type MastSpot, type SchemeId } from './layouts';
import { lampsByFlux } from './library';
import { fit, solve, type Problem, type Surface } from './solver';

export interface DesignRequest {
  /** Pitch, stands, calculation grids, maintenance factor and, for `current`, the masts. */
  base: Project;
  standard: string;
  /** The figures of a standard the user typed in. */
  custom?: CustomNorm;
  scheme: 'auto' | SchemeId;
  /** Masts placed by hand, in pitch coordinates, when `scheme` is `custom`. */
  masts?: MastSpot[];
  /** Floodlights to choose from; an option uses one of them throughout. */
  types: LumType[];
  /** Largest angle of an aiming axis from vertical, degrees. */
  maxTilt: number;
  /** Mounting height for all masts; chosen by rule when absent. */
  height?: number;
  reflectance: number;
}

export interface DesignOption {
  scheme: SchemeId;
  name: string;
  type: LumType;
  /** World positions of the mast heads and their luminaire counts. */
  masts: { x: number; y: number; z: number; count: number }[];
  lums: Luminaire[];
  /** kW. */
  power: number;
  figures: Figures;
  checks: Check[];
  ok: boolean;
  /** The light is also even between the points of the norm grid, without dark or glaring patches. */
  even: boolean;
}

export type Progress = (done: number, total: number, label: string) => void;

interface Spot {
  x: number;
  y: number;
  z: number;
}

/** Luminaires that are placed together: mirror images of one aim, or a single one. */
interface Group {
  spots: Spot[];
  aims: [number, number][];
}

interface Candidates {
  /** The requirements of the standard. */
  problem: Problem;
  /** An extra aim of our own: even light also between the norm's grid points. */
  even: Surface;
  groups: Group[];
}

interface Job {
  layout: Layout;
  type: LumType;
  /** Aiming limit used for this job. */
  maxTilt: number;
}

/**
 * The norm is judged on grid points about 5 m apart, and a solver that only sees those leaves dark
 * gaps and bright spots between them. So it also looks halfway between: there the darkest value
 * should reach this share of the required uniformity, and the brightest at most 4 times the darkest.
 */
const BETWEEN = 0.85;
const PATCHES = 0.25;
/** How much dearer an uneven plan counts when options are compared. */
const UNEVEN = 1.4;
/** Most luminaires an option may have. */
const MOST = 720;
/** How long to keep looking once two plans pass, and how many combinations to solve at most. */
const PATIENCE = 15_000;
const SOLVES = 30;
const RAD = Math.PI / 180;

/** How many of the judged grid points a point stands for, when the grid mirrors itself about the pitch axes. */
function quadrant(grid: Grid, frame: Frame) {
  const points = planePoints(grid, 'h');
  const local: [number, number][] = [];
  for (let k = 0; k < points.length; k += 3) local.push(frame.local(points[k], points[k + 1]));
  const has = (u: number, v: number) => local.some(([a, b]) => Math.abs(a - u) < 0.05 && Math.abs(b - v) < 0.05);
  if (!local.every(([u, v]) => has(-u, v) && has(u, -v))) return null;
  const index: number[] = [];
  const weight: number[] = [];
  local.forEach(([u, v], k) => {
    if (u < -0.05 || v < -0.05) return;
    index.push(k);
    weight.push((Math.abs(u) < 0.05 ? 1 : 2) * (Math.abs(v) < 0.05 ? 1 : 2));
  });
  return { index, weight };
}

const opposite: Record<Side, Side> = { north: 'south', south: 'north', east: 'west', west: 'east' };
/** The stands together with their mirror images: what a mirrored design has to shine past. */
const mirroredStands = (stands: Stand[] = []) => [...stands, ...stands.map((s) => ({ ...s, side: opposite[s.side] }))];

/** The pitch as a regular lattice of aim points. */
function aimLattice(frame: Frame) {
  const nu = Math.max(9, Math.min(21, Math.round(frame.length / 5)));
  let nv = Math.max(7, Math.min(15, Math.round(frame.width / 5)));
  if (nv % 2 === 0) nv--;
  const u = Array.from({ length: nu }, (_, i) => ((i + 0.5) / nu - 0.5) * frame.length);
  const v = Array.from({ length: nv }, (_, j) => ((j + 0.5) / nv - 0.5) * frame.width);
  return { u, v };
}

function lampFor(type: LumType, spot: Spot, aim: [number, number], ground: number): Luminaire {
  const dx = aim[0] - spot.x;
  const dy = aim[1] - spot.y;
  const tilt = Math.atan2(Math.hypot(dx, dy), spot.z - ground) / RAD;
  const rot = rotationFrom({ azimuth: Math.atan2(dy, dx) / RAD, tilt, spin: 0 });
  return { id: 0, poleId: 0, typeId: type.id, pos: [spot.x, spot.y, spot.z], rot, flux: type.flux, power: type.power, factor: 1 };
}

/** Plans for the masts that are already in the project. */
function currentLayout(base: Project, frame: Frame): Layout | null {
  const spots = mastsOf(base).map((m) => {
    const [u, v] = frame.local(m.x, m.y);
    return { u, v, h: m.z - frame.ground };
  });
  if (!spots.length) return null;
  return { id: 'current', name: SCHEME_NAMES.current, masts: spots };
}

/**
 * Orbits of a mast plan under the two mirrorings, each given by its mast in the positive
 * quadrant, or null when the plan does not mirror itself.
 */
function orbits(spots: MastSpot[]) {
  const near = (u: number, v: number, h: number) =>
    spots.find((s) => Math.hypot(s.u - u, s.v - v) < 2 && Math.abs(s.h - h) < 1.5);
  const reps = spots.filter((s) => s.u > -1.5 && s.v > -1.5);
  if (!spots.every((s) => near(-s.u, s.v, s.h) && near(s.u, -s.v, s.h))) return null;
  return reps.map((rep) => {
    const images = ([[1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([a, b]) => ({ a, b, spot: near(a * rep.u, b * rep.v, rep.h)! }));
    return { rep, images, onU: Math.abs(rep.u) <= 1.5, onV: Math.abs(rep.v) <= 1.5 };
  });
}

function buildCandidates(request: DesignRequest, std: Standard, job: Job, frame: Frame, grid: Grid): Candidates {
  const { base } = request;
  const { layout, type } = job;
  const field = fieldOf(base)!;
  const vertical = !!std.ev;
  const q = quadrant(grid, frame);
  const plan = q ? orbits(layout.masts) : null;
  const symmetric = !!(q && plan);

  const pointsOf = (all: Float64Array, keep?: number[]) =>
    keep ? Float64Array.from(keep.flatMap((k) => [all[3 * k], all[3 * k + 1], all[3 * k + 2]])) : all;
  // The grid shifted by half a step both ways, out to the edges of the calculation area.
  const shifted: Grid = {
    ...grid,
    nx: grid.nx + 1,
    ny: grid.ny + 1,
    width: (grid.width * (grid.nx + 1)) / grid.nx,
    height: (grid.height * (grid.ny + 1)) / grid.ny,
  };
  const between = symmetric ? quadrant(shifted, frame)! : null;
  const onGrid = pointsOf(planePoints(grid, 'h'), symmetric ? q.index : undefined);
  const offGrid = pointsOf(planePoints(shifted, 'h'), between?.index);
  const n = onGrid.length / 3;
  // A column holds the horizontal values (norm points first), then the four vertical planes.
  const h = Float64Array.from([...onGrid, ...offGrid]);
  const nh = h.length / 3;
  const e = pointsOf(planePoints(grid, 'pu'), symmetric ? q.index : undefined);
  const size = vertical ? nh + 4 * n : nh;

  const worldSpot = (s: MastSpot): Spot => {
    const [x, y] = frame.world(s.u, s.v);
    return { x, y, z: frame.ground + s.h };
  };
  const lattice = aimLattice(frame);
  const reach = Math.tan(job.maxTilt * RAD);
  const groups: Group[] = [];
  const cells: { orbit: number; i: number; j: number }[] = [];
  const units = symmetric
    ? plan!.map((o) => ({ spot: o.rep, orbit: o }))
    : layout.masts.map((spot) => ({ spot, orbit: null }));

  units.forEach(({ spot, orbit }, index) => {
    lattice.u.forEach((u, i) => {
      lattice.v.forEach((v, j) => {
        // A mast on an axis would otherwise offer each pair of mirrored aims twice.
        if (orbit && ((orbit.onU && u < -0.01) || (orbit.onV && v < -0.01))) return;
        if (Math.hypot(u - spot.u, v - spot.v) > reach * spot.h) return;
        const group: Group = orbit
          ? {
              spots: orbit.images.map((m) => worldSpot(m.spot)),
              aims: orbit.images.map((m) => frame.world(m.a * u, m.b * v)),
            }
          : { spots: [worldSpot(spot)], aims: [frame.world(u, v)] };
        groups.push(group);
        cells.push({ orbit: index, i, j });
      });
    });
  });

  const at = new Map(cells.map((c, k) => [`${c.orbit}:${c.i}:${c.j}`, k]));
  const neighbours = cells.map((c) => {
    const out: number[] = [];
    for (let di = -2; di <= 2; di++) {
      for (let dj = -2; dj <= 2; dj++) {
        if ((!di && !dj) || Math.abs(di) + Math.abs(dj) > 2) continue;
        const k = at.get(`${c.orbit}:${c.i + di}:${c.j + dj}`);
        if (k !== undefined) out.push(k);
      }
    }
    return Int32Array.from(out);
  });

  const blocked: Blocker | undefined = blockerFor(field, symmetric ? mirroredStands(base.stands) : base.stands, base.buildings);
  const normals = (['pu', 'pv'] as const).map((p) => planeNormal(field, p));
  const data = new Float32Array(groups.length * size);
  groups.forEach((group, column) => {
    const offset = column * size;
    group.spots.forEach((spot, k) => {
      const source: Source = toSource(lampFor(type, spot, group.aims[k], frame.ground), type);
      for (let p = 0; p < nh; p++) {
        // Horizontal plane.
        let wx = h[3 * p] - source.x;
        let wy = h[3 * p + 1] - source.y;
        let wz = h[3 * p + 2] - source.z;
        let d2 = wx * wx + wy * wy + wz * wz;
        let d = Math.sqrt(d2);
        if (wz < 0 && !blocked?.(source.x, source.y, source.z, h[3 * p], h[3 * p + 1], h[3 * p + 2])) {
          data[offset + p] += (base.maintenance * intensityTowards(source, wx / d, wy / d, wz / d) * (-wz / d)) / d2;
        }
        if (!vertical || p >= n) continue;
        // Vertical planes share the intensity towards the point; only one of each pair is lit.
        wx = e[3 * p] - source.x;
        wy = e[3 * p + 1] - source.y;
        wz = e[3 * p + 2] - source.z;
        d2 = wx * wx + wy * wy + wz * wz;
        d = Math.sqrt(d2);
        if (blocked?.(source.x, source.y, source.z, e[3 * p], e[3 * p + 1], e[3 * p + 2])) continue;
        const factor = (base.maintenance * intensityTowards(source, wx / d, wy / d, wz / d)) / (d2 * d);
        const along = -(wx * normals[0][0] + wy * normals[0][1]);
        const across = -(wx * normals[1][0] + wy * normals[1][1]);
        data[offset + nh + (along > 0 ? 0 : n) + p] += Math.abs(along) * factor;
        data[offset + nh + (across > 0 ? 2 * n : 3 * n) + p] += Math.abs(across) * factor;
      }
    });
  });

  const weights = symmetric ? q.weight : Array<number>(n).fill(1);
  /** A surface over some of the four vertical planes (1–4) or the horizontal one (0). */
  const surface = (blocks: number[], need: Standard['eh']): Surface => ({
    index: Int32Array.from(blocks.flatMap((b) => weights.map((_, p) => (b ? nh + (b - 1) * n + p : p)))),
    weight: Float64Array.from(blocks.flatMap(() => weights.map((w) => w / blocks.length))),
    avg: need.avg,
    min: need.min ?? 0,
    u1: need.u1 ?? 0,
    u2: need.u2 ?? 0,
  });
  const surfaces = [surface([0], std.eh)];
  if (std.ev) {
    // In a mirrored design "towards one goal" and "towards the other" are mirror images.
    if (symmetric) surfaces.push(surface([1, 2], std.ev), surface([3, 4], std.ev));
    else surfaces.push(...[1, 2, 3, 4].map((b) => surface([b], std.ev!)));
  }
  const betweenWeights = between?.weight ?? Array<number>(nh - n).fill(1);
  const even: Surface = {
    index: Int32Array.from({ length: nh }, (_, p) => p),
    weight: Float64Array.from([...weights, ...betweenWeights]),
    avg: 0.95 * std.eh.avg,
    min: 0,
    u1: std.eh.u1 ? BETWEEN * std.eh.u1 : PATCHES,
    u2: BETWEEN * (std.eh.u2 ?? 0),
  };
  return { problem: { size, count: groups.length, data, surfaces, neighbours }, even, groups };
}


/** Numbers masts counter-clockwise from the near left corner and luminaires by their aim. */
function toLuminaires(type: LumType, candidates: Candidates, counts: Int32Array, frame: Frame) {
  const placed: { lum: Luminaire; spot: Spot; aim: [number, number] }[] = [];
  counts.forEach((count, column) => {
    const group = candidates.groups[column];
    for (let c = 0; c < count; c++) {
      group.spots.forEach((spot, k) => placed.push({ lum: lampFor(type, spot, group.aims[k], frame.ground), spot, aim: group.aims[k] }));
    }
  });
  const key = (s: Spot) => `${s.x.toFixed(2)}:${s.y.toFixed(2)}:${s.z.toFixed(2)}`;
  const angle = (s: Spot) => {
    const [u, v] = frame.local(s.x, s.y);
    return Math.atan2(Math.abs(v) < 0.5 ? 0 : v, Math.abs(u) < 0.5 ? 0 : u);
  };
  const spots = [...new Map(placed.map((p) => [key(p.spot), p.spot])).values()].sort((a, b) => angle(a) - angle(b));
  const pole = new Map(spots.map((s, k) => [key(s), k]));
  placed.sort((a, b) => {
    const [au, av] = frame.local(...a.aim);
    const [bu, bv] = frame.local(...b.aim);
    return pole.get(key(a.spot))! - pole.get(key(b.spot))! || Math.round(av - bv) || au - bu;
  });
  const lums = placed.map((p, id) => ({ ...p.lum, id, poleId: pole.get(key(p.spot))! }));
  const masts = spots.map((s) => ({ ...s, count: placed.filter((p) => key(p.spot) === key(s)).length }));
  return { lums, masts };
}

/** Rough price of an option in "kW": the installed power plus something for every metre of mast. */
export const cost = (o: { power: number; masts: { z: number }[] }, ground = 0) =>
  o.power + o.masts.reduce((s, m) => s + 2 * ((m.z - ground) / 10) ** 2, 0);

const shortfall = (o: DesignOption) => o.checks.reduce((s, c) => s + c.short, 0);

export function design(request: DesignRequest, progress: Progress = () => {}): DesignOption[] {
  const { base } = request;
  const std = standardFor(request.standard, request.custom);
  const field = fieldOf(base);
  const grid = mainGrid(base);
  if (!std) throw new Error('Не выбрана норма освещения.');
  if (!field || !grid) throw new Error('В проекте нет поля или расчётного растра.');
  if (!request.types.length) throw new Error('Не выбран ни один прожектор.');
  const frame = pitchFrame(field);

  let plans: Layout[];
  if (request.scheme === 'custom') {
    const spots = (request.masts ?? []).filter((m) => m.h > 1);
    if (!spots.length) throw new Error('Не задано ни одной мачты.');
    plans = [{ id: 'custom', name: 'Свои мачты', masts: spots }];
  } else if (request.scheme === 'current') {
    const current = currentLayout(base, frame);
    if (!current) throw new Error('В проекте нет мачт.');
    plans = [current];
  } else {
    plans = layouts(frame.length, frame.width, base.stands, request.height).filter(
      (l) => request.scheme === 'auto' || l.id === request.scheme,
    );
  }
  if (!plans.length) throw new Error('Для такого поля эта схема мачт не подходит.');

  // Luminaires needed by flux alone; floodlights far too small or too large for the pitch are skipped.
  const estimate = (type: LumType) => lampsByFlux(std, frame.length * frame.width, type, base.maintenance);
  let types = request.types.filter((t) => estimate(t) >= 2.5 && estimate(t) <= MOST * 0.7);
  if (!types.length) {
    types = [...request.types].sort((a, b) => Math.abs(Math.log(estimate(a) / 60)) - Math.abs(Math.log(estimate(b) / 60))).slice(0, 1);
  }

  const jobs: Job[] = plans.flatMap((layout) => types.map((type) => ({ layout, type, maxTilt: request.maxTilt })));
  const total = jobs.length + Math.min(jobs.length, 12);
  let done = 0;
  const step = (text: string) => progress(Math.min(done++, total - 1), total, text);
  const label = (job: Job) => `${job.layout.name}${job.layout.tall ? ' (высокие)' : ''} · ${job.type.name}`;

  // Screen every combination with the quick continuous fit; its price is an optimistic estimate.
  const mastCost = (layout: Layout) => layout.masts.reduce((s, m) => s + 2 * (m.h / 10) ** 2, 0);
  const screened = jobs.map((job) => {
    step(`Оцениваю: ${label(job)}`);
    const candidates = buildCandidates(request, std, job, frame, grid);
    if (!candidates.problem.count) return { job, price: Infinity, miss: Infinity, reachable: false };
    const start = fit(candidates.problem, 180);
    const lamps = start.total * (candidates.groups[0].spots.length || 1);
    return {
      job,
      price: (lamps * job.type.power) / 1000 + mastCost(job.layout),
      miss: start.penalty,
      reachable: start.penalty < 1 && lamps <= MOST,
    };
  });
  screened.sort((a, b) =>
    a.reachable !== b.reachable ? (a.reachable ? -1 : 1) : a.reachable ? a.price - b.price : a.miss - b.miss,
  );

  // In rounds over the mast schemes, so that the options differ: the best combination of every
  // scheme first, then the runners-up.
  const schemes = [...new Set(screened.map((s) => s.job.layout.id))].map((id) => screened.filter((s) => s.job.layout.id === id));
  const queue = Array.from({ length: Math.max(...schemes.map((l) => l.length)) }, (_, round) =>
    schemes.flatMap((list) => (list[round] ? [{ ...list[round], round }] : [])),
  ).flat();

  /** Solves for `margin` times the requirements and judges the result by the real calculation. */
  const attempt = (job: Job, candidates: Candidates, margin: number) => {
    const most = Math.floor(MOST / candidates.groups[0].spots.length);
    const tighten = (s: Surface): Surface => ({ ...s, avg: s.avg * margin, min: s.min * margin, u1: s.u1 * margin, u2: s.u2 * margin });
    const plain: Problem = { ...candidates.problem, surfaces: candidates.problem.surfaces.map(tighten) };
    // With even light if that can be had, else by the standard alone.
    const problem: Problem = { ...plain, surfaces: [...plain.surfaces, tighten(candidates.even)] };
    let solution = solve(problem, fit(problem), most);
    const even = solution.feasible;
    if (!even) solution = solve(plain, fit(plain), most);
    if (!solution.total) return null;
    const { lums, masts } = toLuminaires(job.type, candidates, solution.counts, frame);
    // A plan that leaves masts empty is really a smaller plan: drop it unless it was asked for.
    const unused = masts.length < job.layout.masts.length;
    if (unused && request.scheme === 'auto') return null;
    const types = base.types.some((t) => t.id === job.type.id) ? base.types : [...base.types, job.type];
    const figures = figuresFor({ ...base, types, lums }, std, request.reflectance);
    const checks = checkStandard(std, figures);
    const option: DesignOption = {
      scheme: job.layout.id,
      name: unused ? `${job.layout.name} (задействовано ${masts.length})` : job.layout.name,
      type: job.type,
      masts,
      lums,
      power: (lums.length * job.type.power) / 1000,
      figures,
      checks,
      ok: passes(checks),
      even,
    };
    return { option, solved: solution.feasible };
  };

  const run = (job: Job): DesignOption | null => {
    const candidates = buildCandidates(request, std, job, frame, grid);
    if (!candidates.problem.count) return null;
    let best = attempt(job, candidates, 1);
    // The solver takes mirrored halves for equal, which real photometry and hand-placed masts only
    // nearly are. If the full calculation then misses by a hair, ask for a little more and retry.
    for (const margin of [1.03, 1.07]) {
      if (!best || best.option.ok || !best.solved) break;
      const next = attempt(job, candidates, margin);
      if (!next || (!next.option.ok && shortfall(next.option) >= shortfall(best.option))) break;
      best = next;
    }
    return best?.option ?? null;
  };

  const options: DesignOption[] = [];
  const price = (o: DesignOption) => cost(o, frame.ground) * (o.even ? 1 : UNEVEN);
  const started = Date.now();
  let solved = 0;
  for (const next of queue) {
    const { job, reachable, round } = next;
    const passing = options.filter((o) => o.ok);
    if (solved >= SOLVES) break;
    if (passing.length) {
      // Once something works: no runners-up that cannot beat it, and no plans far from working.
      // (The quick estimate is pessimistic when vertical planes are judged, hence the slack.)
      if (round > 0 && (!reachable || next.price > 1.15 * Math.min(...passing.map(price)))) continue;
      if (next.miss > 15) continue;
      if (passing.length >= 2 && Date.now() - started > PATIENCE) break;
    } else if (!reachable && (solved >= 10 || (solved >= 4 && Date.now() - started > PATIENCE))) {
      break; // Nothing is likely to work: a few of the closest misses are enough to show why.
    }
    step(`Расставляю прицелы: ${label(job)}`);
    solved++;
    let option = run(job);
    // Too much glare: aim less steeply.
    if (option && !option.ok && option.checks.every((c) => c.ok || c.id === 'gr') && job.maxTilt > 55) {
      option = run({ ...job, maxTilt: job.maxTilt - 6 }) ?? option;
    }
    if (option) options.push(option);
  }
  progress(total, total, 'Готово');
  if (!options.length) {
    throw new Error('При такой высоте мачт прожекторы не достают до поля под разрешённым наклоном. Увеличьте высоту мачт или наклон.');
  }

  options.sort((a, b) => (a.ok !== b.ok ? (a.ok ? -1 : 1) : a.ok ? price(a) - price(b) : shortfall(a) - shortfall(b)));
  // One option per plan and floodlight; the cheaper height wins. Passing options hide the
  // failing ones, and those far dearer than the best are not worth offering.
  const seen = new Set<string>();
  const unique = options.filter((o) => {
    const id = `${o.scheme}|${o.type.id}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const best = unique[0];
  if (!best?.ok) return unique.slice(0, 3);
  const good = unique.filter((o) => o.ok && price(o) <= 2.5 * price(best) && o.power <= 1.7 * best.power);
  // The cheapest first, then other mast schemes, then other floodlights on the same schemes.
  const varied = good.filter((o, k) => good.findIndex((p) => p.scheme === o.scheme) === k);
  return [...varied, ...good.filter((o) => !varied.includes(o))].slice(0, 4);
}
