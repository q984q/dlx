import type { Photometry } from './photometry.ts';
import type { SpillZone } from './spill.ts';
import type { Underlay } from './underlay.ts';
import type { Variant } from './variants.ts';
import type { Fence, FenceSide } from './fence.ts';
import type { Vec3 } from './vec.ts';

/** Прямоугольник на плане, стороны вдоль осей x и y, метры. */
export interface Rect {
  cx: number;
  cy: number;
  /** Длина вдоль x. */
  l: number;
  /** Ширина вдоль y. */
  w: number;
}

export interface Mast {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Высота установки прожекторов, м. */
  h: number;
}

export interface Luminaire {
  id: string;
  mastId: string;
  typeId: string;
  /** Точка крепления, м. */
  pos: Vec3;
  /** Точка, в которую направлен луч, м. */
  aim: Vec3;
  /** Поворот корпуса вокруг луча, градусы. */
  roll: number;
  /** Поток, заданный вручную вместо паспортного, лм. */
  flux?: number;
}

export interface CalcGrid {
  id: string;
  name: string;
  rect: Rect;
  /** Высота расчётной плоскости, м. */
  z: number;
  nx: number;
  ny: number;
  /** true — крайние точки лежат на границе площадки, false — в центрах ячеек. */
  edge: boolean;
  /** Что насчитал сам DIALux, если результат сохранён в файле. */
  dialux?: { avg: number; min: number; max: number; values: number[] };
}

/** Требования к освещённости; незаданное не проверяется. */
export interface Limits {
  avg?: number;
  min?: number;
  /** Eмин / Eмакс. */
  u1?: number;
  /** Eмин / Eср. */
  u2?: number;
}

export interface ProjectInfo {
  name: string;
  object: string;
  customer: string;
  author: string;
}

export interface Project {
  version: 1;
  info: ProjectInfo;
  /** Вид объекта: футбол (по умолчанию), футзал, баскетбол, волейбол, гандбол, теннис. */
  sport?: string;
  /** Размеченное поле. */
  pitch: Rect;
  /** Освещаемая территория вокруг поля. */
  ground: Rect;
  /** Коэффициент эксплуатации: доля потока, которая остаётся к концу срока между обслуживаниями. */
  maintenance: number;
  types: Photometry[];
  masts: Mast[];
  luminaires: Luminaire[];
  grids: CalcGrid[];
  /** Сетка, по которой считаются итоговые показатели. */
  gridId: string;
  /** Класс, под который проектируют, или «custom». */
  normId: string;
  /** Свои требования для класса «custom». */
  custom: Limits & { gr?: number };
  /** Правка одного прожектора повторяется на зеркальных мачтах. */
  symmetric: boolean;
  /**
   * Высота мачт зафиксирована: установка уже построена, поднимать и переставлять мачты нельзя.
   * Доводка работает только прицелами, числом и типом прожекторов.
   */
  heightLocked?: boolean;
  /** Трибуны вдоль бровок: сколько рядов и какие. Затеняют поле и влияют на расстановку опор. */
  stands?: Stands;
  /** Ограда по периметру: высота, отступ, стороны. Глухая даёт тень. */
  fence?: Fence;
  /** Зона окружения по CIE 150: по ней проверяется засветка за границей участка. */
  spillZone?: SpillZone;
  /**
   * Высота плоскостей вертикальной освещённости, м. FIFA и EN 12193 считают 1 м;
   * если проектные плоскости заданы на 1,5 м, ставится 1,5.
   */
  evZ?: number;
  /** Подложка плана: растровый чертёж участка под моделью. */
  underlay?: Underlay;
  /** Учитывать переотражённый от стен и свода свет (метод раздельного потока). */
  reflect?: boolean;
  /** Пояс светового климата для оценки КЕО: «1», «2», «3». */
  daylightZone?: string;
  /** Снимки вариантов установки: по ним в отчёте строится сравнение. */
  variants?: Variant[];
  /** Зал над площадкой: высота, форма перекрытия, крепление прожекторов, окна. */
  hall?: Hall;
}

/** Крепление прожекторов. На мачтах — открытая площадка, на стене или на своде — зал. */
export type Mount = 'mast' | 'wall' | 'ceiling';

/** Окна в зале: низ и верх проёма и стены, где они есть. */
export interface HallWindows {
  sides: Record<FenceSide, boolean>;
  /** Низ проёма от пола, м. */
  sill: number;
  /** Верх проёма от пола, м. */
  top: number;
}

/**
 * Помещение над площадкой.
 *
 * `flat` — обычный зал: стены и плоский потолок. `dome` — надувной свод (air dome):
 * вертикальная стена до `wall` и круговой свод до конька `h`. Дневной свет не считается:
 * окна нужны, чтобы их было видно и чтобы не ставить прожекторы вплотную к остеклению.
 */
export interface Hall {
  /** Высота: у зала — до потолка, у свода — до конька, м. */
  h: number;
  kind: 'flat' | 'dome';
  mount: Mount;
  /** Высота вертикальной стены у свода, м. */
  wall?: number;
  windows?: HallWindows;
}

export interface Stands {
  /** Число рядов. */
  rows: number;
  /** Глубина ряда, м. */
  tread: number;
  /** Подъём ряда, м. Высота трибуны — это rows × rise, её можно задать и напрямую. */
  rise: number;
  /** Отступ от бровки до первого ряда, м. */
  gap: number;
  /** Ещё две трибуны за воротами, той же высоты и глубины. */
  behindGoals?: boolean;
}

let counter = 0;
export const newId = (prefix: string): string =>
  `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

/**
 * Шаг расчётной сетки по EN 12193: p = 0,2·5^lg(d), где d — длинная сторона площадки.
 * Число точек по каждой стороне берётся нечётным, чтобы ряд прошёл через ось поля.
 */
export function standardGridCounts(l: number, w: number): { nx: number; ny: number } {
  const d = Math.max(l, w);
  const p = 0.2 * Math.pow(5, Math.log10(d));
  const odd = (n: number) => {
    const lower = Math.max(3, 2 * Math.floor((n - 1) / 2) + 1);
    return n - lower <= 1 + 1e-9 ? lower : lower + 2;
  };
  return { nx: odd(l / p), ny: odd(w / p) };
}

export function rectBounds(r: Rect): { x0: number; y0: number; x1: number; y1: number } {
  return { x0: r.cx - r.l / 2, y0: r.cy - r.w / 2, x1: r.cx + r.l / 2, y1: r.cy + r.w / 2 };
}

export function gridPoint(grid: CalcGrid, i: number, j: number): Vec3 {
  const { x0, y0 } = rectBounds(grid.rect);
  const fx = grid.edge ? i / Math.max(1, grid.nx - 1) : (i + 0.5) / grid.nx;
  const fy = grid.edge ? j / Math.max(1, grid.ny - 1) : (j + 0.5) / grid.ny;
  return [x0 + fx * grid.rect.l, y0 + fy * grid.rect.w, grid.z];
}

/** Точки сетки построчно: x меняется быстрее, y растёт от ряда к ряду. */
export function gridPoints(grid: CalcGrid): Float64Array {
  const out = new Float64Array(grid.nx * grid.ny * 3);
  let k = 0;
  for (let j = 0; j < grid.ny; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const p = gridPoint(grid, i, j);
      out[k++] = p[0];
      out[k++] = p[1];
      out[k++] = p[2];
    }
  }
  return out;
}

export function activeGrid(p: Project): CalcGrid {
  const g = p.grids.find((x) => x.id === p.gridId) ?? p.grids[0];
  if (!g) throw new Error('В проекте нет расчётной сетки');
  return g;
}

export const typeOf = (p: Project, l: Luminaire): Photometry | undefined => p.types.find((t) => t.id === l.typeId);
export const luminaireFlux = (l: Luminaire, t: Photometry | undefined): number => l.flux ?? t?.flux ?? 0;
