import type { FenceSide } from './fence';
import { hallOf, roofAt } from './hall';
import type { Project } from './project';
import { surfacesOf } from './reflection';

/**
 * Дневной свет: оценка КЕО методом раздельного потока (BRE / Jones).
 *
 * Что считается. Небо — сплошная облачность по МКО: L(θ) = Lz·(1 + 2·sin θ)/3, где θ — высота
 * светила над горизонтом. Наружная горизонтальная освещённость такого неба
 * E_нар = 7πLz/9, поэтому КЕО не зависит от яркости неба и считается как отношение.
 *
 * 1. Геометрическая составляющая: для каждой точки площадки суммируем вклад всех окон —
 *    яркость неба в направлении на участок окна, умноженная на телесный угол участка и косинус
 *    угла падения. Это прямой свет из окна без учёта отражений.
 * 2. Отражённая составляющая: вошедший поток E_нар·A_окна·τ отражается от пола, стен и свода
 *    и возвращается на площадку: Φ·ρ/(A·(1 − ρ)) — та же формула, что у переотражённого света
 *    от прожекторов.
 *
 * Чего нет: солнца и инсоляции, затенения соседними зданиями и деревьями, штор и жалюзи,
 * переплётов и откосов, неравномерности яркости неба по азимуту. Поэтому это оценка, а не
 * протокол: в отчёте она так и подписана.
 */

/** Пропускание света окном: двухкамерный стеклопакет с загрязнением. */
export const GLAZING = 0.72;
/**
 * Отношение вертикальной освещённости к горизонтальной под открытым небом МКО: 0,396.
 * Через окно входит не E_нар·A, а 0,396·E_нар·A — на вертикальную плоскость падает меньше.
 * Без этой поправки отражённая составляющая завышается вдвое.
 */
export const VERTICAL_OF_HORIZONTAL = 0.396;
/** Шаг разбиения окна на участки, м. Мельче 0,5 м точность уже не растёт. */
const PATCH = 0.6;

/** Пояс светового климата по СН РК 2.04-05-2002\*, табл. 5: боковое освещение. */
export const KEO_ZONE: Record<string, number> = { '1': 1.2, '2': 1.0, '3': 0.7 };
/** Для спортивных залов берут 60 % от табличного значения (примечание к табл. 5). */
export const HALL_SHARE = 0.6;

export interface Daylight {
  /** Средний, наименьший и наибольший КЕО по площадке, %. */
  avg: number;
  min: number;
  max: number;
  /** Требуемый КЕО для зала с учётом пояса, %. */
  need: number;
  /** Пояс светового климата, на который считали. */
  zone: string;
  /** Доля площади с КЕО ниже требуемого, 0…1. */
  below: number;
  /** Площадь остекления, м². */
  glass: number;
  /** Геометрическая и отражённая составляющие среднего КЕО, %. */
  sky: number;
  reflected: number;
  /** Точки площадки, где считали: [x, y, КЕО]. */
  points: [number, number, number][];
}

interface WindowRect {
  side: FenceSide;
  /** Углы окна в мировых координатах. */
  a: [number, number, number];
  b: [number, number, number];
  /** Внутренняя нормаль стены: куда смотрит окно из зала. */
  normal: [number, number, number];
}

/** Окна зала по мировым координатам: ленты остекления на выбранных стенах. */
export function windowsOf(project: Project): WindowRect[] {
  const hall = hallOf(project);
  const w = hall?.windows;
  if (!hall || !w) return [];
  const g = project.ground;
  const x0 = g.cx - g.l / 2;
  const x1 = g.cx + g.l / 2;
  const y0 = g.cy - g.w / 2;
  const y1 = g.cy + g.w / 2;
  const out: WindowRect[] = [];
  const add = (side: FenceSide, from: [number, number], to: [number, number], normal: [number, number, number]) => {
    if (!w.sides[side]) return;
    const bottom = Math.max(0, Math.min(w.sill, w.top - 0.1));
    const cap = (x: number, y: number) => Math.max(bottom + 0.1, Math.min(w.top, roofAt(hall, g, x, y) - 0.1));
    const topFrom = cap(from[0], from[1]);
    const topTo = cap(to[0], to[1]);
    const t = Math.min(topFrom, topTo);
    out.push({
      side,
      a: [from[0], from[1], bottom],
      b: [to[0], to[1], t],
      normal,
    });
  };
  // Ближняя стена — y0, дальняя — y1, левая — x0, правая — x1 (так же, как у ограды).
  add('near', [x0, y0], [x1, y0], [0, 1, 0]);
  add('far', [x0, y1], [x1, y1], [0, -1, 0]);
  add('left', [x0, y0], [x0, y1], [1, 0, 0]);
  add('right', [x1, y0], [x1, y1], [-1, 0, 0]);
  return out;
}

/** Наружная горизонтальная освещённость неба МКО при Lz = 1: 7π/9. */
const SKY_E = (7 * Math.PI) / 9;

/** Яркость участка неба в направлении (dx, dy, dz) при Lz = 1. */
const skyL = (dz: number, r: number): number => (1 + 2 * (dz / r)) / 3;

/**
 * КЕО в точке на полу. Окно разбивается на участки PATCH × PATCH; участок берётся, если он
 * виден из точки (нормаль стены смотрит в зал) и лежит выше горизонта.
 */
function keoAt(x: number, y: number, windows: WindowRect[]): number {
  let sum = 0;
  for (const win of windows) {
    const [ax, ay, az] = win.a;
    const [bx, by, bz] = win.b;
    const across = Math.abs(ax - bx) > Math.abs(ay - by) ? 0 : 1;
    const lu = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / PATCH));
    const lv = Math.max(1, Math.ceil((bz - az) / PATCH));
    const du = Math.hypot(bx - ax, by - ay) / lu;
    const dv = (bz - az) / lv;
    const area = du * dv;
    for (let i = 0; i < lu; i++) {
      const u = (i + 0.5) / lu;
      const px = ax + (bx - ax) * u;
      const py = ay + (by - ay) * u;
      for (let j = 0; j < lv; j++) {
        const pz = az + (j + 0.5) * dv;
        // Вектор «точка → участок окна».
        const vx = px - x;
        const vy = py - y;
        const vz = pz;
        const r2 = vx * vx + vy * vy + vz * vz;
        if (r2 < 0.01) continue;
        const r = Math.sqrt(r2);
        // Участок виден, только если он смотрит в зал: cos ψ = −(n · направление из окна в точку).
        const toPoint = -vx * win.normal[0] - vy * win.normal[1];
        if (toPoint <= 0) continue;
        const cosPsi = toPoint / r;
        // Косинус падения на горизонтальную плоскость точки.
        const cosPhi = vz / r;
        if (cosPhi <= 0) continue;
        sum += skyL(vz, r) * (area * cosPsi) / r2 * cosPhi;
      }
    }
    void across;
  }
  return sum / SKY_E;
}

/**
 * КЕО по площадке. Шаг точек — 1 м; в зале этого достаточно, чтобы увидеть, что у дальних
 * стен темнее, а у окон светлее.
 */
export function daylightOf(project: Project, zone = '3'): Daylight | null {
  const hall = hallOf(project);
  const windows = windowsOf(project);
  if (!hall || !windows.length) return null;
  const surfaces = surfacesOf(project);
  if (!surfaces) return null;

  const glass = windows.reduce(
    (sum, w) => sum + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) * (w.b[2] - w.a[2]),
    0,
  );
  // Отражённая составляющая: вошедший поток отражается от поверхностей помещения.
  const reflected =
    (VERTICAL_OF_HORIZONTAL * GLAZING * glass * surfaces.rho) / (surfaces.total * (1 - surfaces.rho));

  const { pitch } = project;
  const nx = Math.max(3, Math.round(pitch.l / 1) + 1);
  const ny = Math.max(3, Math.round(pitch.w / 1) + 1);
  const points: [number, number, number][] = [];
  let sum = 0;
  let min = Infinity;
  let max = 0;
  let below = 0;
  const zoneValue = KEO_ZONE[zone] ?? KEO_ZONE['3']!;
  const need = Math.round(zoneValue * HALL_SHARE * 100) / 100;
  for (let j = 0; j < ny; j++) {
    const y = pitch.cy - pitch.w / 2 + (pitch.w * j) / (ny - 1);
    for (let i = 0; i < nx; i++) {
      const x = pitch.cx - pitch.l / 2 + (pitch.l * i) / (nx - 1);
      const keo = (keoAt(x, y, windows) * GLAZING + reflected) * 100;
      points.push([x, y, keo]);
      sum += keo;
      if (keo < min) min = keo;
      if (keo > max) max = keo;
      if (keo < need) below++;
    }
  }
  const avg = sum / points.length;
  return {
    avg,
    min: min === Infinity ? 0 : min,
    max,
    need,
    zone,
    below: below / points.length,
    glass,
    sky: avg - reflected * 100,
    reflected: reflected * 100,
    points,
  };
}
