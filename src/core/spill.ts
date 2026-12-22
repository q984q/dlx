import { rectBounds, type Project, type Rect } from './project';

/**
 * Засветка за пределами участка: сколько света уходит за границу площадки.
 *
 * CIE 150 «Guide on the limitation of the effects of obtrusive light» задаёт предельную
 * освещённость в зависимости от зоны окружения: E1 — заповедники и тёмный пригород,
 * E2 — сельская местность, E3 — пригород, E4 — городской центр. Регламент КФФ и
 * руководства FIFA эту величину не нормируют, поэтому зону выбирает проектировщик.
 *
 * Считается горизонтальная освещённость на земле по контуру за границей освещаемой
 * территории, уже с коэффициентом эксплуатации. CIE 150 нормирует вертикальную
 * освещённость на окнах жилых домов, поэтому значения здесь — ориентир для сравнения,
 * а не готовое соответствие пункту норм.
 */

export const SPILL_ZONES = {
  E1: { limit: 2, where: 'заповедник, тёмная местность' },
  E2: { limit: 5, where: 'сельская местность' },
  E3: { limit: 10, where: 'пригород, спальный район' },
  E4: { limit: 25, where: 'город, центр' },
} as const;

export type SpillZone = keyof typeof SPILL_ZONES;

export const SPILL_ZONE_IDS = Object.keys(SPILL_ZONES) as SpillZone[];

/** Полосы за границей участка, м. */
export const SPILL_REACH = [5, 10, 20, 30] as const;

export interface SpillRow {
  /** Ширина полосы от границы участка, м. */
  distance: number;
  /** Наибольшая освещённость в полосе, лк. */
  max: number;
  /** Средняя по точкам полосы, лк. */
  avg: number;
  /** Где именно максимум: X и Y, м. */
  at: [number, number];
}

export interface Spill {
  zone: SpillZone;
  /** Предел выбранной зоны, лк. */
  limit: number;
  /** Наибольшая засветка по всем полосам, лк. */
  max: number;
  /** Где она: X и Y, м. */
  at: [number, number] | null;
  /** Полоса, в которой оказался максимум, м. */
  distance: number | null;
  rows: SpillRow[];
  /** Превышен ли предел зоны. */
  over: boolean;
}

/**
 * Граница участка: освещаемая территория вместе с опорами. Мачты часто стоят за
 * освещаемой площадкой, и мерить засветку сразу за ней было бы нечестно: под мачтой
 * светло, но это ещё участок.
 */
export function siteRect(project: Project): Rect {
  const b = rectBounds(project.ground);
  let { x0, y0, x1, y1 } = b;
  for (const m of project.masts) {
    x0 = Math.min(x0, m.x);
    x1 = Math.max(x1, m.x);
    y0 = Math.min(y0, m.y);
    y1 = Math.max(y1, m.y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, l: x1 - x0, w: y1 - y0 };
}

/**
 * Точки по контуру прямоугольника, отодвинутого от участка на `distance` метров.
 * Шаг вдоль контура — около 5 м; углы попадают в выборку один раз.
 */
export function spillRing(
  site: { cx: number; cy: number; l: number; w: number },
  distance: number,
  step = 5,
): Float64Array {
  const x0 = site.cx - site.l / 2 - distance;
  const x1 = site.cx + site.l / 2 + distance;
  const y0 = site.cy - site.w / 2 - distance;
  const y1 = site.cy + site.w / 2 + distance;
  const points: number[] = [];
  const side = (ax: number, ay: number, bx: number, by: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / step));
    // Последнюю точку стороны не берём: она же первый угол следующей.
    for (let i = 0; i < n; i++) {
      const t = i / n;
      points.push(ax + (bx - ax) * t, ay + (by - ay) * t, 0);
    }
  };
  side(x0, y0, x1, y0);
  side(x1, y0, x1, y1);
  side(x1, y1, x0, y1);
  side(x0, y1, x0, y0);
  return Float64Array.from(points);
}

/** Статистика полосы без полного расчёта: нужна и советам, и отчёту. */
export function spillRow(distance: number, values: ArrayLike<number>, points: Float64Array, k = 1): SpillRow {
  let max = 0;
  let sum = 0;
  let at: [number, number] = [0, 0];
  for (let i = 0; i < values.length; i++) {
    const v = Math.max(0, values[i]!);
    sum += v;
    if (v > max) {
      max = v;
      at = [points[i * 3]!, points[i * 3 + 1]!];
    }
  }
  return { distance, max: max * k, avg: values.length ? (sum / values.length) * k : 0, at };
}

/** Предел зоны засветки: не заданная зона — E2, как у сельской местности. */
export const spillLimit = (zone?: SpillZone | string): number => SPILL_ZONES[(zone as SpillZone) ?? 'E2']?.limit ?? SPILL_ZONES.E2.limit;

export const spillZoneOf = (project: Project): SpillZone => (project.spillZone && project.spillZone in SPILL_ZONES ? project.spillZone : 'E2');

/** Пустой итог: им подменяется расчёт, если он сорвался. */
export const emptySpill = (project: Project): Spill =>
  sumSpill(
    SPILL_REACH.map((distance) => ({ distance, max: 0, avg: 0, at: [0, 0] as [number, number] })),
    spillZoneOf(project),
  );

/** Собирает итог из полос: где максимум и превышен ли предел. */
export function sumSpill(rows: SpillRow[], zone: SpillZone): Spill {
  let max = 0;
  let at: [number, number] | null = null;
  let distance: number | null = null;
  for (const r of rows) {
    if (r.max > max) {
      max = r.max;
      at = r.at;
      distance = r.distance;
    }
  }
  const limit = SPILL_ZONES[zone].limit;
  return { zone, limit, max, at, distance, rows, over: max > limit };
}
