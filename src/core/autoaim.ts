import { accumulate, emitterOf, fifaGrid, HORIZONTAL, verticalNormals, type Normal } from './lighting';
import type { Norm } from './norms';
import { gridPoints, type CalcGrid, type Limits, type Luminaire, type Mast, type Project } from './project';
import type { Photometry } from './photometry';
import { clamp, type Vec3 } from './vec';

/** Отражение относительно осей поля: [знак x, знак y]. */
type Mirror = readonly [1 | -1, 1 | -1];
const IDENTITY: Mirror = [1, 1];
const GROUPS: Mirror[][] = [
  [IDENTITY, [-1, 1], [1, -1], [-1, -1]],
  [IDENTITY, [-1, 1]],
  [IDENTITY, [1, -1]],
  [IDENTITY, [-1, -1]],
  [IDENTITY],
];

interface Member {
  luminaire: Luminaire;
  mirror: Mirror;
}

/** Группа прожекторов, которые наводятся вместе: сам прожектор и его зеркальные двойники. */
interface Variable {
  members: Member[];
  type: Photometry;
  /** Прожектор на осевой мачте без пары: целится только вдоль оси. */
  axisX: boolean;
  axisY: boolean;
  /** Точка прицеливания относительно центра поля. */
  aim: [number, number];
  tableKey: string;
}

export interface AimStep {
  luminaires: Luminaire[];
  /** 0…1. */
  progress: number;
}

const samePlace = (m: Mast, x: number, y: number, h: number) => Math.hypot(m.x - x, m.y - y) < 0.8 && Math.abs(m.h - h) < 0.5;

/**
 * Подбирает точки прицеливания так, чтобы выполнить требования класса, а затем сделать поле ровнее.
 *
 * Сначала для каждой мачты считается вклад прожектора, направленного в каждый узел сетки на поле.
 * Дальше прожекторы по очереди перебирают все узлы и остаются там, где общая картина лучше,
 * пока улучшения не кончатся; в конце точки уточняются до полуметра. Если мачты стоят симметрично,
 * зеркальные прожекторы наводятся вместе. После каждого прохода отдаётся промежуточный результат.
 */
export function* autoAim(project: Project, grid: CalcGrid, norm: Norm): Generator<AimStep, void> {
  const { pitch } = project;
  const types = new Map(project.types.map((t) => [t.id, t]));
  const variables = buildVariables(project, types);
  if (variables.length === 0) return;

  const plane = norm.grid === 'fifa' ? fifaGrid(pitch) : grid;
  const normals = norm.grid === 'fifa' && norm.ev ? [HORIZONTAL, ...verticalNormals(pitch)] : [HORIZONTAL];
  const points = gridPoints(plane);
  const n = points.length / 3;
  const judge = new Judge(n, project.maintenance, norm.eh, normals.length > 1 ? norm.ev : undefined);

  const contribution = (v: Variable, aim: readonly [number, number]): Float32Array => {
    const out = new Float32Array(n * normals.length);
    for (const m of v.members) {
      const target: Vec3 = [pitch.cx + aim[0] * m.mirror[0], pitch.cy + aim[1] * m.mirror[1], 0];
      accumulate(emitterOf({ ...m.luminaire, aim: target, roll: 0 }, v.type), points, normals as Normal[], out);
    }
    return out;
  };

  // Узлы, в которые можно целиться.
  const step = clamp(Math.max(pitch.l, pitch.w) / 22, 1.5, 5);
  const nx = 2 * Math.round(pitch.l / 2 / step) + 1;
  const ny = 2 * Math.round(pitch.w / 2 / step) + 1;
  const nodes: [number, number][] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) nodes.push([(i / (nx - 1) - 0.5) * pitch.l, (j / (ny - 1) - 0.5) * pitch.w]);
  }

  const tables = new Map<string, { aims: [number, number][]; rows: Float32Array[] }>();
  const allowed = (v: Variable, [x, y]: readonly [number, number]) => {
    const first = v.members[0]!.luminaire.pos;
    const distance = Math.hypot(pitch.cx + x - first[0], pitch.cy + y - first[1]);
    // Круче 70° от вертикали не наводим: руководство FIFA ограничивает так слепящее действие.
    return distance <= first[2] * Math.tan((70 * Math.PI) / 180) && (!v.axisX || x === 0) && (!v.axisY || y === 0);
  };
  for (const v of variables) {
    if (tables.has(v.tableKey)) continue;
    let aims = nodes.filter((a) => allowed(v, a));
    if (aims.length < 6) aims = nodes.filter((a) => (!v.axisX || a[0] === 0) && (!v.axisY || a[1] === 0));
    tables.set(v.tableKey, { aims, rows: aims.map((a) => contribution(v, a)) });
  }

  const sum = new Float64Array(n * normals.length);
  const rows = variables.map((v) => contribution(v, v.aim));
  for (const r of rows) addTo(sum, r, 1);
  let cost = judge.cost(sum, null);

  const snapshot = (progress: number): AimStep => {
    const aims = new Map<string, Vec3>();
    for (const v of variables) {
      for (const m of v.members) {
        aims.set(m.luminaire.id, [round(pitch.cx + v.aim[0] * m.mirror[0]), round(pitch.cy + v.aim[1] * m.mirror[1]), 0]);
      }
    }
    return {
      progress,
      luminaires: project.luminaires.map((l) => {
        const aim = aims.get(l.id);
        return aim ? { ...l, aim, roll: 0 } : l;
      }),
    };
  };

  const order = variables.map((_, i) => i);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const shuffle = () => {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
  };

  // Перебор узлов.
  const sweeps = 14;
  for (let s = 0; s < sweeps; s++) {
    shuffle();
    const before = cost;
    for (const k of order) {
      const v = variables[k]!;
      const table = tables.get(v.tableKey)!;
      addTo(sum, rows[k]!, -1);
      let best = judge.cost(sum, rows[k]!);
      let choice = -1;
      for (let c = 0; c < table.rows.length; c++) {
        const value = judge.cost(sum, table.rows[c]!, best);
        if (value < best) {
          best = value;
          choice = c;
        }
      }
      if (choice >= 0) {
        v.aim = [...table.aims[choice]!];
        rows[k] = table.rows[choice]!;
      }
      addTo(sum, rows[k]!, 1);
      cost = best;
    }
    yield snapshot((0.7 * (s + 1)) / sweeps);
    if (before - cost < before * 0.002) break;
  }

  // Уточнение вокруг найденных узлов, до полуметра.
  const fine = [2, 1, 0.5];
  for (let f = 0; f < fine.length; f++) {
    const d = fine[f]!;
    shuffle();
    for (const k of order) {
      const v = variables[k]!;
      addTo(sum, rows[k]!, -1);
      let best = judge.cost(sum, rows[k]!);
      const base: [number, number] = [Math.round(v.aim[0] / 0.5) * 0.5, Math.round(v.aim[1] / 0.5) * 0.5];
      const from = [...v.aim];
      const tries: [number, number][] = [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d], [d, d], [d, -d], [-d, d], [-d, -d]];
      let snapped = false;
      for (const [dx, dy] of tries) {
        const aim: [number, number] = [
          v.axisX ? 0 : clamp(base[0] + dx, -pitch.l / 2, pitch.l / 2),
          v.axisY ? 0 : clamp(base[1] + dy, -pitch.w / 2, pitch.w / 2),
        ];
        if (aim[0] === from[0] && aim[1] === from[1]) continue;
        const row = contribution(v, aim);
        const value = judge.cost(sum, row);
        // Первая попытка — округление до полуметра: его принимаем, даже если стало чуть хуже.
        if (value < best || (!snapped && dx === 0 && dy === 0)) {
          snapped = true;
          best = value;
          v.aim = aim;
          rows[k] = row;
        }
      }
      addTo(sum, rows[k]!, 1);
      cost = best;
    }
    yield snapshot(0.7 + (0.3 * (f + 1)) / fine.length);
  }
}

const round = (v: number) => Math.round(v * 1000) / 1000;

function addTo(sum: Float64Array, row: Float32Array, sign: 1 | -1): void {
  for (let i = 0; i < sum.length; i++) sum[i]! += sign * row[i]!;
}

/**
 * Оценка картины. Большой штраф — за невыполненные требования, малый — за неровность: сначала
 * выполняется норма, потом поле выравнивается. Вертикальные плоскости весят меньше, потому что
 * при четырёх мачтах их требования недостижимы и не должны портить горизонтальные.
 */
class Judge {
  private readonly planes: { limits: Limits; low: number; high: number; weight: number }[];

  constructor(
    private readonly n: number,
    private readonly maintenance: number,
    eh: Limits,
    ev?: Limits,
  ) {
    const plane = (limits: Limits, weight: number) => {
      // Запас к равномерности, чтобы результат не балансировал на границе нормы.
      const low = clamp((limits.u2 ?? 0.7) + 0.04, 0.3, 0.86);
      const high = limits.u1 ? low / clamp(limits.u1 + 0.05, 0.2, 0.9) : low / 0.55;
      return { limits, low, high, weight };
    };
    this.planes = [plane(eh, 1), ...(ev ? [0, 1, 2, 3].map(() => plane(ev, 0.02)) : [])];
  }

  /** Стоимость суммы sum + row; считать дальше worse нет смысла. */
  cost(sum: Float64Array, row: Float32Array | null, worse = Infinity): number {
    const { n } = this;
    let total = 0;
    for (let p = 0; p < this.planes.length; p++) {
      const { limits, low, high, weight } = this.planes[p]!;
      const o = p * n;
      let s = 0;
      for (let i = o; i < o + n; i++) s += sum[i]! + (row ? row[i]! : 0);
      const avg = s / n;
      if (!(avg > 0)) return Infinity;
      const lo = low * avg;
      const hi = high * avg;
      let under = 0;
      let over = 0;
      let spread = 0;
      for (let i = o; i < o + n; i++) {
        const v = sum[i]! + (row ? row[i]! : 0);
        const d = v - avg;
        spread += d * d;
        if (v < lo) under += (lo - v) * (lo - v);
        else if (v > hi) over += (v - hi) * (v - hi);
      }
      const k = 1 / (n * avg * avg);
      let plane = 300 * (under + over) * k + 0.6 * spread * k;
      if (limits.avg) {
        const short = 1.03 - (avg * this.maintenance) / limits.avg;
        if (short > 0) plane += 300 * short * short;
        plane += (0.1 * limits.avg) / (avg * this.maintenance + limits.avg);
      }
      total += weight * plane;
      if (total > worse) return total;
    }
    return total;
  }
}

/* ---------- симметрия ---------- */

function buildVariables(project: Project, types: Map<string, Photometry>): Variable[] {
  const { cx, cy } = project.pitch;
  const own = new Map<string, Luminaire[]>();
  for (const m of project.masts) {
    own.set(
      m.id,
      project.luminaires
        .filter((l) => l.mastId === m.id && types.has(l.typeId))
        .sort((a, b) => (a.typeId < b.typeId ? -1 : a.typeId > b.typeId ? 1 : (a.flux ?? 0) - (b.flux ?? 0))),
    );
  }
  const signature = (m: Mast) => own.get(m.id)!.map((l) => `${l.typeId}:${l.flux ?? ''}`).join();
  const partner = (m: Mast, g: Mirror) =>
    project.masts.find((q) => samePlace(q, cx + (m.x - cx) * g[0], cy + (m.y - cy) * g[1], m.h) && signature(q) === signature(m));
  const group = GROUPS.find((gs) => project.masts.every((m) => gs.every((g) => partner(m, g))))!;

  const variables: Variable[] = [];
  const seen = new Set<string>();
  for (const mast of project.masts) {
    if (seen.has(mast.id)) continue;
    const images = group.map((g) => ({ g, mast: partner(mast, g)! }));
    images.forEach((i) => seen.add(i.mast.id));
    const stabilizer = images.filter((i) => i.mast.id === mast.id).map((i) => i.g);
    const lists = new Map(images.map((i) => [i.mast.id, own.get(i.mast.id)!]));
    const count = lists.get(mast.id)!.length;
    const h = stabilizer.length;

    // Прожекторы одного типа на осевой мачте делятся на зеркальные пары.
    for (let i = 0; i < count; ) {
      const lead = lists.get(mast.id)![i]!;
      const full = Array.from({ length: h }, (_, q) => lists.get(mast.id)![i + q]).every(
        (l) => l && l.typeId === lead.typeId && l.flux === lead.flux,
      );
      const size = full ? h : 1;
      const used = new Map<string, number>();
      const members: Member[] = [];
      for (const image of images) {
        const taken = used.get(image.mast.id) ?? 0;
        if (taken >= size) continue;
        used.set(image.mast.id, taken + 1);
        members.push({ luminaire: lists.get(image.mast.id)![i + taken]!, mirror: image.g });
      }
      const alone = size < h;
      const axisX = alone && stabilizer.some((g) => g[0] === -1);
      const axisY = alone && stabilizer.some((g) => g[1] === -1);
      variables.push({
        members,
        type: types.get(lead.typeId)!,
        axisX,
        axisY,
        aim: [axisX ? 0 : lead.aim[0] - cx, axisY ? 0 : lead.aim[1] - cy],
        tableKey: [mast.id, lead.typeId, lead.flux ?? '', size, axisX, axisY].join('|'),
      });
      i += size;
    }
  }
  return variables;
}
