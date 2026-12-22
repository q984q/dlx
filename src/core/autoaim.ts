import {
  accumulate,
  emitterOf,
  fifaGrid,
  glare,
  HORIZONTAL,
  verticalNormals,
  type Emitter,
  type Normal,
} from './lighting';
import { fifaViews, Goal, veilRow, type Views } from './goal';
import { hallOf } from './hall';
import { aimPolicy, type Norm } from './norms';
import { gridPoints, type CalcGrid, type Luminaire, type Mast, type Project, type Rect } from './project';
import { SCHEMES, mastSpot, type Aim, type MastSpot } from './schemes';
import type { Photometry } from './photometry';
import { obstaclesOf, visibleMask } from './shadows';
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
  /** Положение мачты относительно поля и номер прожектора на ней — для схем наведения. */
  spot: MastSpot;
  index: number;
  count: number;
  /** Куда ставит прожектор схема наведения. */
  spotAims: Map<string, [number, number]>;
}

/** Что умеет один прожектор или группа: свет на расчётные плоскости и вклад в слепящее действие. */
interface Row {
  light: Float32Array;
  veil: Float32Array | null;
}

export interface AimStep {
  luminaires: Luminaire[];
  /** 0…1. */
  progress: number;
  /** Схема наведения, с которой начали: её название видят в интерфейсе. */
  scheme?: string;
}

/** Сколько точек сетки максимум участвует в поиске и сколько строк вкладов держим в памяти. */
const MAX_POINTS = 600;
const MAX_ROWS = 25000;

const samePlace = (m: Mast, x: number, y: number, h: number) =>
  Math.hypot(m.x - x, m.y - y) < 0.8 && Math.abs(m.h - h) < 0.5;

/**
 * Подбирает точки прицеливания так, чтобы выполнить требования класса, а затем сделать поле ровнее.
 *
 * Наводка идёт в два этапа, как у проектировщика. Сначала из библиотеки схем наведения выбирается
 * та, что лучше всех выполняет норму на этом поле, — это стартовая расстановка. Потом каждый
 * прожектор по очереди перебирает узлы сетки на поле и остаётся там, где общая картина лучше
 * по всем требованиям нормы сразу: средняя, минимум, обе равномерности, вертикальные плоскости,
 * слепящее действие и перепады. В конце точки уточняются до полуметра. Если мачты стоят
 * симметрично, зеркальные прожекторы наводятся вместе. После каждого прохода отдаётся
 * промежуточный результат.
 */
export function* autoAim(project: Project, grid: CalcGrid, norm: Norm): Generator<AimStep, void> {
  const { pitch } = project;
  const types = new Map(project.types.map((t) => [t.id, t]));
  const variables = buildVariables(project, types, pitch);
  if (variables.length === 0) return;

  // Зал проверяется по ВСН 1-73 ещё и по вертикали на 1…5 м, поэтому наводка должна её видеть:
  // иначе «Навести автоматически» разводит лучи только по полу, а у стен остаётся темно.
  const hallVertical = !!(norm.evHall && hallOf(project));
  const basePolicy = aimPolicy(norm);
  const policy = hallVertical ? { ...basePolicy, ev: Math.max(basePolicy.ev, 0.15) } : basePolicy;
  // Требование к вертикали в зале — по средней худшей плоскости, а не по минимуму в точке:
  // плоскость, обращённая от приборов, всегда даёт ноль.
  const normGoal: Norm = hallVertical && !norm.ev ? { ...norm, ev: { avg: norm.evHall! } } : norm;
  const plane = norm.grid === 'fifa' ? fifaGrid(pitch) : grid;
  const normals =
    (norm.grid === 'fifa' && norm.ev) || hallVertical ? [HORIZONTAL, ...verticalNormals(pitch)] : [HORIZONTAL];

  // Поиск идёт по прореженной сетке: на больших полях полная сетка дала бы таблицы вкладов
  // в гигабайты. Итог всё равно считается по сетке нормы — прореживается только прицел.
  const stride = Math.max(1, Math.ceil(Math.sqrt((plane.nx * plane.ny) / MAX_POINTS)));
  const nx = Math.floor((plane.nx - 1) / stride) + 1;
  const ny = Math.floor((plane.ny - 1) / stride) + 1;
  const full = gridPoints(plane);
  const points = new Float64Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const from = (j * stride * plane.nx + i * stride) * 3;
      const to = (j * nx + i) * 3;
      points[to] = full[from]!;
      points[to + 1] = full[from + 1]!;
      points[to + 2] = full[from + 2]!;
    }
  }
  const n = points.length / 3;
  // Слепящее действие считаем всегда, когда политика его учитывает: у КФФ предел в регламенте
  // не задан, но игровое поле всё равно не должно слепить — берём предел УЕФА 50.
  const glareLimit = norm.gr ?? (policy.gr > 0 ? 50 : undefined);
  const goal = new Goal({
    norm: normGoal.gr ? normGoal : { ...normGoal, gr: glareLimit },
    policy,
    n,
    // Перепады считаются только по полной сетке: на прореженной соседние точки далеко друг от друга.
    nx: stride === 1 ? plane.nx : 0,
    ny: stride === 1 ? plane.ny : 0,
    maintenance: project.maintenance,
    vertical: normals.length > 1,
  });

  // Узлы, в которые можно целиться: не больше, чем помещается в бюджет таблиц вкладов.
  const budget = Math.max(60, Math.min(400, Math.floor(MAX_ROWS / variables.length)));
  let step = clamp(Math.max(pitch.l, pitch.w) / 22, 1.5, 5);
  const nodesAt = (s: number) => {
    const cx = 2 * Math.round(pitch.l / 2 / s) + 1;
    const cy = 2 * Math.round(pitch.w / 2 / s) + 1;
    return cx * cy;
  };
  while (nodesAt(step) > budget) step *= 1.4;
  const cnx = 2 * Math.round(pitch.l / 2 / step) + 1;
  const cny = 2 * Math.round(pitch.w / 2 / step) + 1;
  const nodes: [number, number][] = [];
  for (let j = 0; j < cny; j++) {
    for (let i = 0; i < cnx; i++) nodes.push([(i / (cnx - 1) - 0.5) * pitch.l, (j / (cny - 1) - 0.5) * pitch.w]);
  }

  const wantGlare = !!glareLimit && policy.gr > 0;
  const views: Views | null = wantGlare ? fifaViews(pitch, variables.length * nodes.length > 15000 ? 4 : 2) : null;

  const tilt = (policy.tilt * Math.PI) / 180;
  // Если мачта низкая, наклон в пределах политики не достаёт до дальнего угла поля. Тогда предел
  // расширяется ровно настолько, чтобы поле перекрывалось: иначе наводка оставит тёмные углы,
  // а это хуже, чем повышенное слепящее действие. Дальше 85° от вертикали не заходим.
  const maxTilt = (85 * Math.PI) / 180;
  const needed = (pos: Vec3): number => {
    const dx = Math.max(Math.abs(pos[0] - (pitch.cx - pitch.l / 2)), Math.abs(pos[0] - (pitch.cx + pitch.l / 2)));
    const dy = Math.max(Math.abs(pos[1] - (pitch.cy - pitch.w / 2)), Math.abs(pos[1] - (pitch.cy + pitch.w / 2)));
    return Math.min(Math.hypot(dx, dy), pos[2] * Math.tan(maxTilt));
  };
  /** Докуда может дотянуться прожектор этой группы. */
  const reachOf = (v: Variable): number => {
    const pos = v.members[0]!.luminaire.pos;
    return Math.max(Math.max(0.5, pos[2] * Math.tan(tilt)), needed(pos));
  };
  // Тени: если на объекте стоят трибуны, наводка не должна рассчитывать на закрытые точки.
  const obstacles = obstaclesOf(project);
  const masks = new Map<string, Uint8Array>();
  const maskOf = (id: string, pos: Vec3): Uint8Array | undefined => {
    if (obstacles.length === 0) return undefined;
    let mask = masks.get(id);
    if (!mask) {
      mask = visibleMask(pos, points, obstacles);
      masks.set(id, mask);
    }
    return mask;
  };
  const contribution = (v: Variable, aim: readonly [number, number]): Row => {
    const light = new Float32Array(n * normals.length);
    const emitters: Emitter[] = [];
    for (const m of v.members) {
      const target: Vec3 = [pitch.cx + aim[0] * m.mirror[0], pitch.cy + aim[1] * m.mirror[1], 0];
      const e = emitterOf({ ...m.luminaire, aim: target, roll: 0 }, v.type);
      emitters.push(e);
      accumulate(e, points, normals as Normal[], light, maskOf(m.luminaire.id, m.luminaire.pos));
    }
    const veil = views ? veilRow(emitters, views, project.maintenance) : null;
    return { light, veil };
  };

  /** Приводит точку прицеливания к ограничениям: ось мачты, угол наклона, края поля. */
  const fit = (v: Variable, x: number, y: number): [number, number] => {
    const pos = v.members[0]!.luminaire.pos;
    const ax = v.axisX ? 0 : x;
    const ay = v.axisY ? 0 : y;
    const dx = ax - (pos[0] - pitch.cx);
    const dy = ay - (pos[1] - pitch.cy);
    const distance = Math.hypot(dx, dy);
    const reach = reachOf(v);
    const k = distance > reach ? reach / distance : 1;
    return [
      v.axisX ? 0 : clamp(pos[0] - pitch.cx + dx * k, -pitch.l / 2, pitch.l / 2),
      v.axisY ? 0 : clamp(pos[1] - pitch.cy + dy * k, -pitch.w / 2, pitch.w / 2),
    ];
  };

  /** То же, но ещё и с шагом полметра: так точки прицеливания читаются на плане. */
  const settle = (v: Variable, aim: Aim): [number, number] => {
    const half = (value: number) => Math.round(value * 2) / 2;
    return fit(v, half(aim[0]), half(aim[1]));
  };

  const tables = new Map<string, { aims: [number, number][]; rows: Row[] }>();
  const allowed = (v: Variable, [x, y]: readonly [number, number]) => {
    const first = v.members[0]!.luminaire.pos;
    const distance = Math.hypot(pitch.cx + x - first[0], pitch.cy + y - first[1]);
    // Круче предела наклона не наводим: так ограничено слепящее действие.
    return distance <= reachOf(v) && (!v.axisX || x === 0) && (!v.axisY || y === 0);
  };
  for (const v of variables) {
    if (tables.has(v.tableKey)) continue;
    let aims = nodes.filter((a) => allowed(v, a));
    if (aims.length < 6) aims = nodes.filter((a) => (!v.axisX || a[0] === 0) && (!v.axisY || a[1] === 0));
    tables.set(v.tableKey, { aims, rows: aims.map((a) => contribution(v, a)) });
  }

  /* ---------- стартовая расстановка из библиотеки схем ---------- */

  const seeds: { id: string; name: string; aim: (v: Variable) => Aim }[] = [
    { id: 'current', name: '', aim: (v) => v.aim },
    ...SCHEMES.map((s) => ({
      id: s.id,
      name: s.name,
      aim: (v: Variable) => v.spotAims.get(s.id) ?? v.aim,
    })),
  ];
  /** Строит картину для набора наводок: вклады прожекторов, суммы и вуаль. */
  const build = (aim: (v: Variable) => Aim) => {
    const aims = variables.map((v) => settle(v, aim(v)));
    const rows = variables.map((v, i) => contribution(v, aims[i]!));
    const sum = new Float64Array(n * normals.length);
    const veil = views ? new Float64Array(views.x.length) : null;
    rows.forEach((r) => {
      addTo(sum, r.light, 1);
      if (veil && r.veil) addTo(veil, r.veil, 1);
    });
    return { rows, sum, veil, aims, cost: 0 };
  };

  // Калибровка слепящего действия по точному расчёту: переводим сумму вуали в показатель GR.
  // Делается по текущим наводкам проекта — до выбора схемы, иначе схемы сравнивались бы без GR.
  const calibrate = (veil: Float64Array, sum: Float64Array) => {
    let worst = 0;
    for (let i = 0; i < veil.length; i++) if (veil[i]! > worst) worst = veil[i]!;
    const avg = mean(sum, n) * project.maintenance;
    const exact = glare(project, avg);
    goal.calibrate({ gr: exact.reduce((m, o) => Math.max(m, o.gr), 0), veil: worst, avg });
  };

  const candidates = seeds.map((seed) => build(seed.aim));
  if (views) calibrate(candidates[0]!.veil!, candidates[0]!.sum);
  candidates.forEach((c) => {
    c.cost = goal.cost(c.sum, null, c.veil, null);
  });
  let best = 0;
  for (let i = 1; i < candidates.length; i++) if (candidates[i]!.cost < candidates[best]!.cost) best = i;
  const start = candidates[best]!;
  const startName = seeds[best]!.name;
  const rows = start.rows;
  const sum = start.sum;
  const veilSum = start.veil;
  let cost = start.cost;
  variables.forEach((v, i) => {
    v.aim = [...start.aims[i]!] as [number, number];
  });

  const snapshot = (progress: number, scheme?: string): AimStep => {
    const aims = new Map<string, Vec3>();
    for (const v of variables) {
      for (const m of v.members) {
        aims.set(m.luminaire.id, [round(pitch.cx + v.aim[0] * m.mirror[0]), round(pitch.cy + v.aim[1] * m.mirror[1]), 0]);
      }
    }
    return {
      progress,
      ...(scheme ? { scheme } : {}),
      luminaires: project.luminaires.map((l) => {
        const aim = aims.get(l.id);
        return aim ? { ...l, aim, roll: 0 } : l;
      }),
    };
  };

  yield snapshot(0.05, startName);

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
      addTo(sum, rows[k]!.light, -1);
      if (veilSum && rows[k]!.veil) addTo(veilSum, rows[k]!.veil!, -1);
      let best = goal.cost(sum, rows[k]!.light, veilSum, rows[k]!.veil);
      let choice = -1;
      for (let c = 0; c < table.rows.length; c++) {
        const next = table.rows[c]!;
        const value = goal.cost(sum, next.light, veilSum, next.veil, best);
        if (value < best) {
          best = value;
          choice = c;
        }
      }
      if (choice >= 0) {
        v.aim = [...table.aims[choice]!];
        rows[k] = table.rows[choice]!;
      }
      addTo(sum, rows[k]!.light, 1);
      if (veilSum && rows[k]!.veil) addTo(veilSum, rows[k]!.veil!, 1);
      cost = best;
    }
    yield snapshot(0.1 + (0.6 * (s + 1)) / sweeps);
    if (before - cost < before * 0.002) break;
  }

  // Уточнение вокруг найденных узлов, до полуметра.
  const fine = [2, 1, 0.5];
  for (let f = 0; f < fine.length; f++) {
    const d = fine[f]!;
    shuffle();
    for (const k of order) {
      const v = variables[k]!;
      addTo(sum, rows[k]!.light, -1);
      if (veilSum && rows[k]!.veil) addTo(veilSum, rows[k]!.veil!, -1);
      let best = goal.cost(sum, rows[k]!.light, veilSum, rows[k]!.veil);
      const base: [number, number] = [Math.round(v.aim[0] / 0.5) * 0.5, Math.round(v.aim[1] / 0.5) * 0.5];
      const from = [...v.aim];
      const tries: [number, number][] = [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d], [d, d], [d, -d], [-d, d], [-d, -d]];
      let snapped = false;
      for (const [dx, dy] of tries) {
        const aim = fit(v, base[0] + dx, base[1] + dy);
        if (aim[0] === from[0] && aim[1] === from[1]) continue;
        const row = contribution(v, aim);
        const value = goal.cost(sum, row.light, veilSum, row.veil);
        // Первая попытка — округление до полуметра: его принимаем, даже если стало чуть хуже.
        if (value < best || (!snapped && dx === 0 && dy === 0)) {
          snapped = true;
          best = value;
          v.aim = aim;
          rows[k] = row;
        }
      }
      addTo(sum, rows[k]!.light, 1);
      if (veilSum && rows[k]!.veil) addTo(veilSum, rows[k]!.veil!, 1);
      cost = best;
    }
    yield snapshot(0.7 + (0.3 * (f + 1)) / fine.length);
  }
}

const round = (v: number) => Math.round(v * 1000) / 1000;

function mean(sum: Float64Array, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) s += sum[i]!;
  return s / n;
}

function addTo(sum: Float64Array, row: Float32Array, sign: 1 | -1): void {
  for (let i = 0; i < sum.length; i++) sum[i]! += sign * row[i]!;
}

/* ---------- симметрия ---------- */

function buildVariables(project: Project, types: Map<string, Photometry>, pitch: Rect): Variable[] {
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
    const spot = mastSpot(mast, pitch);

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
      const spotAims = new Map<string, [number, number]>();
      // Схема задаёт доли половины поля — переводим их в метры от центра.
      SCHEMES.forEach((s) => {
        const [fx, fy] = s.aim(spot, i + (size - 1) / 2, count);
        spotAims.set(s.id, [(fx * pitch.l) / 2, (fy * pitch.w) / 2]);
      });
      variables.push({
        members,
        type: types.get(lead.typeId)!,
        axisX,
        axisY,
        aim: [axisX ? 0 : lead.aim[0] - cx, axisY ? 0 : lead.aim[1] - cy],
        tableKey: [mast.id, lead.typeId, lead.flux ?? '', size, axisX, axisY].join('|'),
        spot,
        index: i + (size - 1) / 2,
        count,
        spotAims,
      });
      i += size;
    }
  }
  return variables;
}
