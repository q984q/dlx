import { intensityAt, tableOf, type Photometry, type PhotometryTable } from './photometry';
import {
  gridPoints,
  luminaireFlux,
  type CalcGrid,
  type Luminaire,
  type Project,
  type Rect,
} from './project';
import { hallOf } from './hall';
import { indirectOf, type Indirect } from './reflection';
import { obstaclesOf, visibleMask, type Obstacle } from './shadows';
import { SPILL_REACH, siteRect, spillRing, spillRow, spillZoneOf, sumSpill, type Spill } from './spill';
import { DEG, add, frameFromAim, scale, type Vec3 } from './vec';

/** Прожектор, готовый к расчёту. */
export interface Emitter {
  readonly table: PhotometryTable;
  /** Поток, тысячи лм: таблица хранит кд/клм. */
  readonly klm: number;
  readonly origin: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly dir: Vec3;
}

/**
 * Свет выходит не из точки крепления, а из стекла, то есть на глубину корпуса ближе к полю.
 * DIALux считает так же: без этой поправки расхождение у мачт 8 м доходит до 5 %, с ней — до 1,3 %.
 */
export function emitterOf(l: Luminaire, t: Photometry): Emitter {
  const f = frameFromAim(l.pos, l.aim, l.roll);
  return {
    table: tableOf(t),
    klm: luminaireFlux(l, t) / 1000,
    origin: add(l.pos, scale(f.dir, t.size[2])),
    x: f.x,
    y: f.y,
    dir: f.dir,
  };
}

/** Нормаль плоскости, на которой считается освещённость. */
export type Normal = Vec3;
export const HORIZONTAL: Normal = [0, 0, 1];

/**
 * Вертикальные плоскости по схеме FIFA: 0° и 180° смотрят вдоль поля, 90° и 270° — поперёк,
 * углы отсчитываются по часовой стрелке.
 */
export function verticalNormals(pitch: Rect): Normal[] {
  const along: Normal[] = [
    [1, 0, 0],
    [0, -1, 0],
    [-1, 0, 0],
    [0, 1, 0],
  ];
  return pitch.l >= pitch.w ? along : [along[3]!, along[0]!, along[1]!, along[2]!];
}

/**
 * Прибавляет к out освещённость от одного прожектора (без коэффициента эксплуатации), лк.
 * `mask` отмечает узлы, до которых свет доходит: 0 — узел закрыт конструкцией.
 * `blocked` — куда ушла бы освещённость, если бы конструкции не было: по ней считается тень.
 */
export function accumulate(
  e: Emitter,
  points: Float64Array,
  normals: Normal[],
  out: Float32Array,
  mask?: Uint8Array,
  blocked?: Float32Array,
): void {
  const n = points.length / 3;
  const [ox, oy, oz] = e.origin;
  const [dx, dy, dz] = e.dir;
  const [xx, xy, xz] = e.x;
  const [yx, yy, yz] = e.y;
  for (let i = 0, k = 0; i < n; i++, k += 3) {
    const vx = points[k]! - ox;
    const vy = points[k + 1]! - oy;
    const vz = points[k + 2]! - oz;
    const d2 = vx * vx + vy * vy + vz * vz;
    if (d2 < 1e-6) continue;
    const inv = 1 / Math.sqrt(d2);
    const candela =
      intensityAt(
        e.table,
        (vx * dx + vy * dy + vz * dz) * inv,
        (vx * xx + vy * xy + vz * xz) * inv,
        (vx * yx + vy * yy + vz * yz) * inv,
      ) * e.klm;
    if (candela === 0) continue;
    const beam = candela / d2;
    const hidden = mask !== undefined && mask[i] === 0;
    for (let m = 0; m < normals.length; m++) {
      const q = normals[m]!;
      const cos = -(vx * q[0] + vy * q[1] + vz * q[2]) * inv;
      if (cos <= 0) continue;
      if (hidden) blocked![m * n + i]! += beam * cos;
      else out[m * n + i]! += beam * cos;
    }
  }
}

/**
 * Освещённость в наборе точек. Помнит вклад каждого прожектора и при правке пересчитывает
 * только изменённые, поэтому прицел можно тащить мышью и видеть новые люксы сразу.
 */
export class Field {
  readonly sum: Float64Array;
  /** Освещённость, которую закрыли конструкции. Пусто, если препятствий нет. */
  readonly blockedSum: Float64Array;
  private readonly parts = new Map<string, { source: Luminaire; type: Photometry; values: Float32Array; blocked: Float32Array | null }>();
  private obstacles: Obstacle[] = [];
  private obstaclesKey = '';

  constructor(
    readonly points: Float64Array,
    readonly normals: Normal[],
  ) {
    this.sum = new Float64Array((points.length / 3) * normals.length);
    this.blockedSum = new Float64Array(this.sum.length);
  }

  /** Возвращает true, если значения изменились. */
  update(project: Project): boolean {
    const types = new Map(project.types.map((t) => [t.id, t]));
    const alive = new Set<string>();
    let changed = false;
    // Трибуны могли подвинуть: тогда весь полевой расчёт пересобирается.
    const obstacles = obstaclesOf(project);
    const key = JSON.stringify(obstacles);
    if (key !== this.obstaclesKey) {
      this.obstacles = obstacles;
      this.obstaclesKey = key;
      this.parts.clear();
      this.sum.fill(0);
      this.blockedSum.fill(0);
      changed = true;
    }
    const shaded = this.obstacles.length > 0;
    for (const l of project.luminaires) {
      const type = types.get(l.typeId);
      if (!type) continue;
      alive.add(l.id);
      const old = this.parts.get(l.id);
      if (old && old.source === l && old.type === type) continue;
      const values = new Float32Array(this.sum.length);
      const blocked = shaded ? new Float32Array(this.sum.length) : null;
      const emitter = emitterOf(l, type);
      const mask = shaded ? visibleMask(emitter.origin, this.points, this.obstacles) : undefined;
      accumulate(emitter, this.points, this.normals, values, mask, blocked ?? undefined);
      if (old) {
        this.combine(old.values, -1);
        if (old.blocked) this.combineBlocked(old.blocked, -1);
      }
      this.combine(values, 1);
      if (blocked) this.combineBlocked(blocked, 1);
      this.parts.set(l.id, { source: l, type, values, blocked });
      changed = true;
    }
    for (const [id, part] of this.parts) {
      if (alive.has(id)) continue;
      this.combine(part.values, -1);
      if (part.blocked) this.combineBlocked(part.blocked, -1);
      this.parts.delete(id);
      changed = true;
    }
    if (this.parts.size === 0) {
      this.sum.fill(0);
      this.blockedSum.fill(0);
    }
    return changed;
  }

  /** Доля света, закрытого конструкциями, в каждом узле: 0…1. */
  shade(): Float64Array | null {
    if (!this.obstacles.length) return null;
    const n = this.points.length / 3;
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const open = this.sum[i]!;
      const closed = this.blockedSum[i]!;
      out[i] = open + closed > 0 ? closed / (open + closed) : 0;
    }
    return out;
  }

  private combine(values: Float32Array, sign: 1 | -1): void {
    const s = this.sum;
    for (let i = 0; i < s.length; i++) s[i]! += sign * values[i]!;
  }

  private combineBlocked(values: Float32Array, sign: 1 | -1): void {
    const b = this.blockedSum;
    for (let i = 0; i < b.length; i++) b[i]! += sign * values[i]!;
  }
}

export interface Stats {
  avg: number;
  min: number;
  max: number;
  /** Eмин / Eмакс. */
  u1: number;
  /** Eмин / Eср. */
  u2: number;
}

/**
 * Худшая из четырёх плоскостей: в зале вертикаль проверяют по каждой стене отдельно, и брать
 * минимум сразу по всем направлениям бессмысленно — плоскость, обращённая от прожекторов,
 * всегда темнее. Возвращаем показатели той плоскости, у которой средняя меньше.
 */
function worstPlane(sum: Float64Array, n: number, add: number): Stats {
  let worst: Stats | null = null;
  for (let c = 0; c < 4; c++) {
    const plane = sum.subarray(c * n, (c + 1) * n).map((v) => v + add);
    const stats = statsOf(plane);
    if (!worst || stats.avg < worst.avg) worst = stats;
  }
  return worst ?? statsOf([]);
}

export function statsOf(values: ArrayLike<number>, from = 0, count = values.length, k = 1): Stats {
  let sum = 0;
  let min = Infinity;
  let max = 0;
  for (let i = from; i < from + count; i++) {
    const v = Math.max(0, values[i]!);
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const avg = count > 0 ? sum / count : 0;
  if (count === 0) min = 0;
  return { avg: avg * k, min: min * k, max: max * k, u1: max > 0 ? min / max : 0, u2: avg > 0 ? min / avg : 0 };
}

/* ---------- слепящее действие ---------- */

export interface Observer {
  x: number;
  y: number;
  /** Наихудший GR по всем направлениям взгляда. */
  gr: number;
  /** Направление этого взгляда, градусы от оси x против часовой стрелки. */
  azimuth: number;
}

export const EYE_HEIGHT = 1.75;
/** Коэффициент отражения газона. */
export const GRASS_REFLECTANCE = 0.2;
const VIEW_STEP = 15;

/**
 * Показатель GR по CIE 112: GR = 27 + 24·lg(Lvl / Lve^0,9).
 * Lvl = 10·Σ(Eглаз/θ²) — вуалирующая яркость от прожекторов в пределах 60° от линии взгляда,
 * Lve = 0,035·ρ·Eср/π — от освещённого газона. Наблюдатели стоят в 96 точках сетки, глаза на
 * высоте 1,75 м, взгляд опущен на 2° и поворачивается с шагом 15°, как в руководстве УЕФА 2023.
 */
export function glare(project: Project, averageHorizontal: number): Observer[] {
  const types = new Map(project.types.map((t) => [t.id, t]));
  const emitters = project.luminaires.flatMap((l) => {
    const t = types.get(l.typeId);
    return t ? [emitterOf(l, t)] : [];
  });
  const lve = (0.035 * GRASS_REFLECTANCE * Math.max(averageHorizontal, 1e-3)) / Math.PI;
  const down = 2 * DEG;
  const count = 360 / VIEW_STEP;
  const sx = new Float64Array(count);
  const sy = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    sx[i] = Math.cos(i * VIEW_STEP * DEG) * Math.cos(down);
    sy[i] = Math.sin(i * VIEW_STEP * DEG) * Math.cos(down);
  }
  const sz = -Math.sin(down);
  const limit = Math.cos(60 * DEG);
  const grid = fifaGrid(project.pitch);
  const spots = gridPoints(grid);
  const out: Observer[] = [];
  const veil = new Float64Array(count);

  for (let p = 0; p < spots.length; p += 3) {
    const px = spots[p]!;
    const py = spots[p + 1]!;
    veil.fill(0);
    for (const e of emitters) {
      const vx = px - e.origin[0];
      const vy = py - e.origin[1];
      const vz = EYE_HEIGHT - e.origin[2];
      const d2 = vx * vx + vy * vy + vz * vz;
      const inv = 1 / Math.sqrt(d2);
      const candela =
        intensityAt(
          e.table,
          (vx * e.dir[0] + vy * e.dir[1] + vz * e.dir[2]) * inv,
          (vx * e.x[0] + vy * e.x[1] + vz * e.x[2]) * inv,
          (vx * e.y[0] + vy * e.y[1] + vz * e.y[2]) * inv,
        ) * e.klm;
      const eye = (candela * project.maintenance) / d2;
      if (eye <= 0) continue;
      for (let k = 0; k < count; k++) {
        const cos = -(vx * sx[k]! + vy * sy[k]! + vz * sz) * inv;
        if (cos <= limit) continue;
        const theta = Math.max(1.5, Math.acos(cos > 1 ? 1 : cos) / DEG);
        veil[k]! += (10 * eye * cos) / (theta * theta);
      }
    }
    let worst = 0;
    for (let k = 1; k < count; k++) if (veil[k]! > veil[worst]!) worst = k;
    const lvl = veil[worst]!;
    const gr = lvl > 0 ? 27 + 24 * Math.log10(lvl / Math.pow(lve, 0.9)) : 0;
    out.push({ x: px, y: py, gr: Math.max(0, gr), azimuth: worst * VIEW_STEP });
  }
  return out;
}

/* ---------- итоги по проекту ---------- */

export const FIFA_GRID_ID = 'fifa';

/** Сетка обмеров FIFA и УЕФА: 12 × 8 точек по линиям поля, 1 м над газоном. */
export function fifaGrid(pitch: Rect): CalcGrid {
  const long = pitch.l >= pitch.w;
  return { id: FIFA_GRID_ID, name: 'FIFA, 96 точек на 1 м', rect: pitch, z: 1, nx: long ? 12 : 8, ny: long ? 8 : 12, edge: true };
}

export interface Results {
  /** Освещённость в точках сетки проекта, лк, уже с коэффициентом эксплуатации. */
  values: Float64Array;
  main: Stats;
  /** Сетка 96 точек: горизонтальная плоскость и четыре вертикальные. */
  fifa: { nx: number; ny: number; planes: Float64Array[]; eh: Stats; ev: Stats[] };
  observers: Observer[];
  gr: number;
  /** Переотражённый свет от стен и свода: null — выключен или это открытая площадка. */
  indirect?: Indirect | null;
  /** Вертикаль у стен зала на 1 и 5 м от пола (ВСН 1-73): только для залов. */
  hallEv?: { z1: Stats; z5: Stats };
  /** Доля света, закрытого трибунами, по точкам сетки проекта; null — препятствий нет. */
  shade: Float64Array | null;
  /** Засветка за границей освещаемой территории по полосам 5/10/20/30 м. */
  spill: Spill;
  /** Вт. */
  power: number;
  /** лм. */
  flux: number;
}

/** Считает итоговые показатели и держит вклад каждого прожектора, чтобы правка одного стоила доли миллисекунды. */
export class Solver {
  private grid: { key: string; field: Field } | null = null;
  /** Горизонталь по 96 точкам: всегда 1 м над газоном. */
  private fifa: { key: string; field: Field } | null = null;
  /** Вертикальные плоскости: своя высота, по умолчанию тоже 1 м. */
  private vertical: { key: string; field: Field } | null = null;
  /** Вертикаль зала на 1 и 5 м от пола: два поля, только когда проект в помещении. */
  private hallEv: { key: string; low: Field; high: Field } | null = null;
  /** Поля засветки: по одному на полосу, чтобы правка прожектора стоила столько же, сколько на поле. */
  private spill = new Map<string, Field>();

  /** Засветка за участком: горизонт на земле по контуру за границей освещаемой территории. */
  private spillOf(project: Project): Spill {
    const k = project.maintenance;
    const site = siteRect(project);
    const rows = SPILL_REACH.map((distance) => {
      const key = JSON.stringify([site, distance]);
      let field = this.spill.get(key);
      if (!field) {
        if (this.spill.size > 24) this.spill.clear();
        field = new Field(spillRing(site, distance), [HORIZONTAL]);
        this.spill.set(key, field);
      }
      field.update(project);
      return spillRow(distance, field.sum, field.points, k);
    });
    return sumSpill(rows, spillZoneOf(project));
  }

  solve(project: Project, grid: CalcGrid): Results {
    const k = project.maintenance;
    const gridKey = JSON.stringify([grid.rect, grid.z, grid.nx, grid.ny, grid.edge]);
    if (this.grid?.key !== gridKey) this.grid = { key: gridKey, field: new Field(gridPoints(grid), [HORIZONTAL]) };
    const reference = fifaGrid(project.pitch);
    const pitchKey = JSON.stringify(project.pitch);
    if (this.fifa?.key !== pitchKey) {
      this.fifa = { key: pitchKey, field: new Field(gridPoints(reference), [HORIZONTAL]) };
    }
    // Вертикаль по КФФ может считаться на 1,5 м: тогда для неё своя сетка точек.
    const evZ = project.evZ && project.evZ > 0 ? project.evZ : 1;
    const vKey = JSON.stringify([pitchKey, evZ]);
    if (this.vertical?.key !== vKey) {
      this.vertical = {
        key: vKey,
        field: new Field(gridPoints({ ...reference, z: evZ }), verticalNormals(project.pitch)),
      };
    }
    // Вертикаль зала: ВСН 1-73 задаёт 30 лк на высоте 1…5 м, поэтому считаем два уровня.
    const room = hallOf(project);
    if (room) {
      const hk = JSON.stringify([pitchKey]);
      if (this.hallEv?.key !== hk) {
        this.hallEv = {
          key: hk,
          low: new Field(gridPoints({ ...reference, z: 1 }), verticalNormals(project.pitch)),
          high: new Field(gridPoints({ ...reference, z: 5 }), verticalNormals(project.pitch)),
        };
      }
      this.hallEv.low.update(project);
      this.hallEv.high.update(project);
    }
    this.grid.field.update(project);
    this.fifa.field.update(project);
    this.vertical.field.update(project);

    const types = new Map(project.types.map((t) => [t.id, t]));
    let power = 0;
    let flux = 0;
    for (const l of project.luminaires) {
      const t = types.get(l.typeId);
      power += t?.power ?? 0;
      flux += luminaireFlux(l, t);
    }

    const scaled = (v: Float64Array) => v.map((x) => Math.max(0, x) * k);
    const n = reference.nx * reference.ny;
    const sum = this.fifa.field.sum;
    const vsum = this.vertical.field.sum;
    const direct = [scaled(sum), ...[0, 1, 2, 3].map((c) => scaled(vsum.subarray(c * n, (c + 1) * n)))];
    const directEh = statsOf(direct[0]!);
    // Переотражённый свет добавляется равномерно: к горизонтали целиком, к вертикалям вдвое меньше.
    const indirect = project.reflect ? indirectOf(project, flux * k, directEh.avg) : null;
    const hs = indirect?.horizontal ?? 0;
    const vs = indirect?.vertical ?? 0;
    const values = scaled(this.grid.field.sum).map((v) => v + hs);
    const planes = direct.map((p, i) => p.map((v) => v + (i === 0 ? hs : vs)));
    const [eh, ...ev] = planes.map((p) => statsOf(p));
    const observers = glare(project, eh!.avg);
    let hallEv: { z1: Stats; z5: Stats } | undefined;
    if (room && this.hallEv) {
      hallEv = {
        z1: worstPlane(scaled(this.hallEv.low.sum), n, vs),
        z5: worstPlane(scaled(this.hallEv.high.sum), n, vs),
      };
    }
    return {
      values,
      main: statsOf(values),
      fifa: { nx: reference.nx, ny: reference.ny, planes, eh: eh!, ev },
      observers,
      gr: observers.reduce((m, o) => Math.max(m, o.gr), 0),
      indirect,
      hallEv,
      shade: this.grid.field.shade(),
      spill: this.spillOf(project),
      power,
      flux,
    };
  }
}
