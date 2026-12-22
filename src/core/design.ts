import { autoAim } from './autoaim';
import { accumulate, emitterOf, HORIZONTAL, Solver } from './lighting';
import { check, type Norm } from './norms';
import { gridPoints, luminaireFlux, newId, rectBounds, type CalcGrid, type Luminaire, type Mast, type Project, type Rect } from './project';
import { defaultGrid, nameMasts } from './dlx';
import { findSport, gridFor } from './sports';
import { makeHall, mountHeight } from './hall';
import type { Hall } from './project';
import { summarize, type Photometry } from './photometry';
import type { Vec3 } from './vec';

export type Layout = 'corners' | 'sides4' | 'sides6' | 'sides8' | 'mixed8';

export const LAYOUTS: { id: Layout; name: string; masts: number }[] = [
  { id: 'corners', name: '4 по углам', masts: 4 },
  { id: 'sides4', name: '4 вдоль', masts: 4 },
  { id: 'sides6', name: '6 вдоль', masts: 6 },
  { id: 'sides8', name: '8 вдоль', masts: 8 },
  { id: 'mixed8', name: '4 по углам и 4 вдоль', masts: 8 },
];

/** Где стоят мачты относительно центра поля. Отступ — от бровки, у угловых — от углового флага. */
export function mastSpots(layout: Layout, l: number, w: number, offset: number): [number, number][] {
  if (layout === 'corners' || layout === 'mixed8') {
    const d = offset / Math.SQRT2;
    const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy): [number, number] => [sx * (l / 2 + d), sy * (w / 2 + d)]));
    const sides = [-1, 1].flatMap((sx) => [-1, 1].map((sy): [number, number] => [sx * l * 0.17, sy * (w / 2 + offset)]));
    return layout === 'corners' ? corners : [...corners, ...sides];
  }
  const shares = { sides4: [-1 / 3, 1 / 3], sides6: [-0.4, 0, 0.4], sides8: [-0.42, -0.14, 0.14, 0.42] }[layout];
  return [-1, 1].flatMap((sy) => shares.map((k): [number, number] => [k * l, sy * (w / 2 + offset)]));
}

const HEIGHTS = [10, 12, 14, 16, 18, 20, 22, 25, 28, 30, 32, 35, 40, 45, 50];

/**
 * Точки установки в зале: ряды подвесов над площадкой и по краям, без опор от пола.
 *
 * Схемы те же, что у открытого поля, но отступ берётся внутрь от бровки: подвес стоит
 * над полом зала, а не на газоне вокруг. Угловые схемы для зала не годятся — там
 * прожекторы уходят в стены, поэтому «4 по углам» превращается в «4 над углами площадки».
 */
export function hallSpots(layout: Layout, l: number, w: number, offset: number): [number, number][] {
  const inset = Math.max(0.8, Math.min(offset, Math.min(l, w) * 0.12));
  const x = l / 2 - inset;
  const y = w / 2 - inset;
  if (layout === 'corners') return [-1, 1].flatMap((sx) => [-1, 1].map((sy): [number, number] => [sx * x, sy * y]));
  if (layout === 'mixed8') {
    const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy): [number, number] => [sx * x, sy * y]));
    const sides = [-1, 1].flatMap((sy) => [-1, 1].map((sx): [number, number] => [sx * x * 0.35, sy * y]));
    return [...corners, ...sides];
  }
  const shares = { sides4: [-0.45, 0.45], sides6: [-0.62, 0, 0.62], sides8: [-0.7, -0.24, 0.24, 0.7] }[layout];
  return [-1, 1].flatMap((sy) => shares.map((k): [number, number] => [k * x, sy * y]));
}

/**
 * Высота, при которой прожекторы видны из центра поля под углом около 28° к горизонту.
 * В раскладках с угловыми мачтами берётся самая дальняя из них — диагональ, а не отступ по
 * бровке: иначе «4 по углам + 4 вдоль» получает высоту боковых мачт и выходит ниже расчётной.
 */
export function suggestHeight(layout: Layout, l: number, w: number, offset: number): number {
  const spots = mastSpots(layout, l, w, offset);
  const reach =
    layout === 'corners' || layout === 'mixed8'
      ? Math.max(...spots.map(([x, y]) => Math.hypot(x, y)))
      : Math.abs(spots[0]![1]);
  const need = reach * Math.tan((28 * Math.PI) / 180);
  return HEIGHTS.find((h) => h >= need - 0.6) ?? 50;
}

export interface DesignInput {
  name: string;
  /** Вид объекта: футбол по умолчанию. */
  sport?: string;
  l: number;
  w: number;
  layout: Layout;
  offset: number;
  height: number;
  type: Photometry;
  /** Прожекторов на мачте. */
  perMast: number;
  normId: string;
  maintenance: number;
  /** Зал, если проект создаётся в помещении: высота, форма, крепление. */
  hall?: Hall;
}

export function createProject(input: DesignInput, library: Photometry[]): Project {
  const sport = findSport(input.sport);
  const pitch: Rect = { cx: 0, cy: 0, l: input.l, w: input.w };
  // В зале точки установки — подвесы под сводом, а не мачты от пола: высота ограничена перекрытием.
  const hall = input.hall ?? (sport.place === 'hall' ? makeHall(sport.id) : undefined);
  const spots = hall ? hallSpots(input.layout, input.l, input.w, input.offset) : mastSpots(input.layout, input.l, input.w, input.offset);
  const height = hall ? Math.min(input.height || 0, mountHeight(hall)) || mountHeight(hall) : input.height;
  const masts: Mast[] = spots.map(([x, y]) => ({ id: newId('m'), name: '', x: cm(x), y: cm(y), h: cm(height) }));
  nameMasts(masts);
  const luminaires = masts.flatMap((m) => mastLuminaires(m, pitch, input.type.id, input.perMast));
  // Сетка расчёта — по виду: у залов своя плотность точек, у футбола остаётся стандартная.
  const counts = gridFor(sport);
  const grid = { ...defaultGrid(pitch), nx: counts.nx, ny: counts.ny };
  const margin = Math.max(3, Math.min(8, input.w * 0.1));
  // В зале освещаемая территория — пол зала: площадка с зоной безопасности, а не участок.
  const ground: Rect = hall
    ? { ...pitch, l: sport.ta?.l ?? input.l + 2, w: sport.ta?.w ?? input.w + 2 }
    : { ...pitch, l: input.l + margin * 2, w: input.w + margin * 2 };
  return {
    version: 1,
    sport: sport.id,
    info: { name: input.name, object: '', customer: '', author: '' },
    pitch,
    ground,
    maintenance: input.maintenance,
    types: [input.type, ...library.filter((t) => t.id !== input.type.id)],
    masts,
    luminaires,
    hall,
    grids: [grid],
    gridId: grid.id,
    normId: input.normId,
    custom: { avg: 200, u2: 0.6, gr: 50 },
    symmetric: true,
  };
}

const cm = (v: number) => Math.round(v * 100) / 100;

/** Прожекторы новой мачты: точки прицеливания веером по ближней к ней части поля. */
/** Число прожекторов в ряду: делитель count, ближайший к «квадратной» раскладке. */
export function gridCols(count: number): number {
  const near = Math.sqrt(count * 1.6);
  let best = 1;
  for (let c = 1; c <= count; c++) if (count % c === 0 && Math.abs(c - near) < Math.abs(best - near)) best = c;
  return best;
}

export function mastLuminaires(mast: Mast, pitch: Rect, typeId: string, count: number): Luminaire[] {
  const { x0, y0, x1, y1 } = rectBounds(pitch);
  // Ряды одинаковой длины: иначе раскладка прицелов не зеркалится на соседние мачты.
  const cols = gridCols(count);
  const rows = Math.ceil(count / cols);
  // Мачта светит на свою половину поля и немного дальше оси.
  const near = (from: number, to: number, at: number, share: number) => {
    const mid = (from + to) / 2;
    const half = ((to - from) / 2) * share;
    const shift = Math.sign(at - mid) * ((to - from) / 2 - half);
    return Math.abs(at - mid) < 1 ? [mid - half, mid + half] : [mid + shift - half, mid + shift + half];
  };
  const [ax, bx] = near(x0, x1, mast.x, 0.6) as [number, number];
  const [ay, by] = near(y0, y1, mast.y, 0.75) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? count - cols * (rows - 1) : cols;
    const aim: Vec3 = [cm(ax + ((c + 0.5) / inRow) * (bx - ax)), cm(ay + ((r + 0.5) / rows) * (by - ay)), 0];
    return { id: newId('l'), mastId: mast.id, typeId, pos: [mast.x, mast.y, mast.h] as Vec3, aim, roll: 0 };
  });
}

/** Сколько таких прожекторов нужно на мачту, чтобы набрать среднюю освещённость. */
export function estimateCount(
  type: Photometry,
  layout: Layout,
  l: number,
  w: number,
  offset: number,
  height: number,
  maintenance: number,
  average: number,
  hall = false,
): number {
  const pitch: Rect = { cx: 0, cy: 0, l, w };
  const grid: CalcGrid = { ...defaultGrid(pitch), nx: 11, ny: 7 };
  const points = gridPoints(grid);
  const spots = hall ? hallSpots(layout, l, w, offset) : mastSpots(layout, l, w, offset);
  let sum = 0;
  let samples = 0;
  for (const [x, y] of spots) {
    const mast: Mast = { id: 'probe', name: '', x, y, h: height };
    for (const lamp of mastLuminaires(mast, pitch, type.id, 15)) {
      const out = new Float32Array(points.length / 3);
      accumulate(emitterOf(lamp, type), points, [HORIZONTAL], out);
      sum += out.reduce((a, b) => a + b, 0) / out.length;
      samples++;
    }
  }
  const one = (sum / samples) * maintenance;
  if (!(one > 0)) return 1;
  return Math.max(1, Math.ceil((average * 1.04) / (one * spots.length)));
}

export interface Suggestion {
  type: Photometry;
  perMast: number;
  /** Все требования к горизонтальной освещённости и слепящему действию выполнены. */
  ok: boolean;
}

/**
 * Перебирает прожекторы и их число: каждый вариант наводится и считается целиком. Выигрывает
 * тот, что выполняет норму при наименьшей мощности. Генератор отдаёт долю выполненной работы.
 */
export function* suggestDesign(
  input: Omit<DesignInput, 'type' | 'perMast' | 'name'>,
  norm: Norm,
  library: Photometry[],
): Generator<number, Suggestion> {
  const { layout, l, w, offset, height, maintenance } = input;
  const candidates = library
    .filter((t) => summarize(t).beam50[0] < 90)
    .map((type) => ({
      type,
      // Норма может задавать только наименьшую освещённость (ВСН 1-73): тогда целимся в среднюю по запасy 0,6.
      n: estimateCount(type, layout, l, w, offset, height, maintenance, norm.eh.avg ?? Math.round((norm.eh.min ?? 200) / 0.6), !!input.hall),
    }))
    .filter((c) => c.n <= 60);
  let best: (Suggestion & { score: number }) | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const { type, n } = candidates[i]!;
    const counts = [...new Set([Math.max(2, n), Math.max(3, Math.ceil(n * 1.2)), Math.max(4, Math.ceil(n * 1.5))])];
    for (let j = 0; j < counts.length; j++) {
      const perMast = counts[j]!;
      let project = createProject({ ...input, name: '', type, perMast }, []);
      const grid = project.grids[0]!;
      for (const step of autoAim(project, grid, norm)) project = { ...project, luminaires: step.luminaires };
      const results = new Solver().solve(project, grid);
      const missed = check(norm, results).filter((c) => c.status === 'fail' && c.group !== 'Вертикальная освещённость' && c.id !== 'maur');
      const lack = missed.reduce((s, c) => s + (c.kind === 'min' ? 1 - c.value / c.limit! : c.value / c.limit! - 1), 0);
      const score = results.power * (perMast > 40 ? 1.3 : 1) * (1 + (missed.length ? 2 + lack * 10 : 0));
      if (!best || score < best.score) best = { type, perMast, ok: missed.length === 0, score };
      yield (i + (j + 1) / counts.length) / candidates.length;
      if (missed.length === 0) break;
    }
  }
  return best ?? { type: library[0]!, perMast: 4, ok: false };
}

export const installedFlux = (p: Project): number =>
  p.luminaires.reduce((s, l) => s + luminaireFlux(l, p.types.find((t) => t.id === l.typeId)), 0);
