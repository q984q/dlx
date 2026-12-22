import { EYE_HEIGHT, type Emitter } from './lighting';
import type { AimPolicy, Norm } from './norms';
import { intensityAt } from './photometry';
import type { Limits } from './project';
import { DEG } from './vec';

/**
 * Целевая функция автонаведения: не «штраф за неровность», а сумма невыполненных требований
 * выбранного класса. Каждое требование нормы — средняя, минимум, обе равномерности, каждая
 * вертикальная плоскость, GR, перепады между точками — даёт свой вклад: относительный недочёт
 * в квадрате, умноженный на вес из политики наведения. Оптимизатор ведёт себя как
 * проектировщик: сначала добивается нормы по всем пунктам, потом выравнивает поле.
 */

/* ---------- наблюдатели и слепящее действие ---------- */

const VIEW_STEP = 15;
const VIEW_COUNT = 360 / VIEW_STEP;
const DOWN = 2 * DEG;
/** 60° от линии взгляда — граница слепящего действия по CIE 112. */
const VEIL_LIMIT = Math.cos(60 * DEG);

const VIEW_X = new Float64Array(VIEW_COUNT);
const VIEW_Y = new Float64Array(VIEW_COUNT);
for (let i = 0; i < VIEW_COUNT; i++) {
  VIEW_X[i] = Math.cos(i * VIEW_STEP * DEG) * Math.cos(DOWN);
  VIEW_Y[i] = Math.sin(i * VIEW_STEP * DEG) * Math.cos(DOWN);
}
const VIEW_Z = -Math.sin(DOWN);

/** Точки, из которых смотрим на прожекторы. */
export interface Views {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

export const viewsOf = (x: ArrayLike<number>, y: ArrayLike<number>): Views => ({
  x: Float64Array.from(x),
  y: Float64Array.from(y),
});

/**
 * Вуалирующая яркость от прожекторов одной группы в каждой точке наблюдения:
 * сумма по 24 направлениям взгляда от (10·Eглаз·cosθ)/θ², как в CIE 112.
 * Сумма, а не максимум по направлениям: так вклад линеен, его можно складывать и вычитать,
 * а в GR он пересчитывается по калибровке на точном расчёте.
 */
export function veilRow(emitters: readonly Emitter[], views: Views, maintenance: number): Float32Array {
  const n = views.x.length;
  const out = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const vx = views.x[p]!;
    const vy = views.y[p]!;
    let total = 0;
    for (const e of emitters) {
      const dx = vx - e.origin[0];
      const dy = vy - e.origin[1];
      const dz = EYE_HEIGHT - e.origin[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const inv = 1 / Math.sqrt(d2);
      const candela =
        intensityAt(
          e.table,
          (dx * e.dir[0] + dy * e.dir[1] + dz * e.dir[2]) * inv,
          (dx * e.x[0] + dy * e.x[1] + dz * e.x[2]) * inv,
          (dx * e.y[0] + dy * e.y[1] + dz * e.y[2]) * inv,
        ) * e.klm;
      const eye = (candela * maintenance) / d2;
      if (eye <= 0) continue;
      for (let k = 0; k < VIEW_COUNT; k++) {
        const cos = -(dx * VIEW_X[k]! + dy * VIEW_Y[k]! + dz * VIEW_Z) * inv;
        if (cos <= VEIL_LIMIT) continue;
        const theta = Math.max(1.5, Math.acos(cos > 1 ? 1 : cos) / DEG);
        total += (10 * eye * cos) / (theta * theta);
      }
    }
    out[p] = total;
  }
  return out;
}

/* ---------- оценка ---------- */

export interface GoalInput {
  norm: Norm;
  policy: AimPolicy;
  /** Число точек на горизонтальной плоскости. */
  n: number;
  /** Размеры сетки: нужны для перепадов между соседними точками. */
  nx: number;
  ny: number;
  maintenance: number;
  /** Считать ли вертикальные плоскости. */
  vertical: boolean;
}

type Measure = 'avg' | 'min' | 'u2' | 'u1';

/** Одно требование нормы в виде цели оптимизатора. */
interface Target {
  /** Что сравниваем. */
  measure: Measure;
  /** min — «не меньше», max — «не больше». */
  kind: 'min' | 'max';
  /** Требуемое значение уже с запасом. */
  value: number;
  weight: number;
}

/** Требования одной плоскости: горизонтальной или вертикальной. */
interface PlaneGoal {
  targets: Target[];
  weight: number;
  /** Насколько средняя может превышать норму, прежде чем это станет пересветом. */
  waste: number;
  /** Средняя по норме: от неё считается пересвет. */
  nominal: number;
}

const clampDeficit = (d: number) => (d > 3 ? 3 : d < 0 ? 0 : d);

export class Goal {
  private readonly planes: PlaneGoal[];
  private readonly gr: Target | null;
  private readonly maur: Target | null;
  /** Точки калибровки: точный GR и наша оценка вуали при тех же наводках. */
  private base: { gr: number; veil: number; avg: number } | null = null;

  constructor(private readonly input: GoalInput) {
    const { norm, policy, vertical } = input;
    const m = policy.margin;
    // Требования с запасом: наводим чуть строже нормы, чтобы результат не балансировал на границе.
    const plane = (limits: Limits, weight: number): PlaneGoal => {
      const targets: Target[] = [];
      if (limits.avg) targets.push({ measure: 'avg', kind: 'min', value: limits.avg * (1 + m), weight: policy.avg });
      if (limits.min) targets.push({ measure: 'min', kind: 'min', value: limits.min * (1 + m), weight: policy.min });
      if (limits.u1)
        targets.push({ measure: 'u1', kind: 'min', value: Math.min(0.95, limits.u1 * (1 + m)), weight: 0.75 * policy.uniformity });
      if (limits.u2)
        targets.push({ measure: 'u2', kind: 'min', value: Math.min(0.95, limits.u2 * (1 + m)), weight: 1.25 * policy.uniformity });
      return { targets, weight, waste: limits.avg ? policy.waste : 0, nominal: limits.avg ?? 0 };
    };
    this.planes = [plane(norm.eh, policy.eh)];
    if (vertical && norm.ev) for (let i = 0; i < 4; i++) this.planes.push(plane(norm.ev, policy.ev));
    this.gr = norm.gr ? { measure: 'avg', kind: 'max', value: norm.gr * (1 - m), weight: policy.gr } : null;
    this.maur = norm.maur
      ? { measure: 'avg', kind: 'max', value: norm.maur.failures * (1 - m), weight: policy.maur }
      : null;
  }

  /** Привязка к точному расчёту: без неё слепящее действие не оценивается. */
  calibrate(base: { gr: number; veil: number; avg: number }): void {
    this.base = base;
  }

  /**
   * Стоимость картины sum + row и вуали veil + veilRow. Если стоимость уже больше worse,
   * счёт прекращается: перебор узлов от этого только быстрее.
   */
  cost(
    sum: Float64Array,
    row: Float32Array | null,
    veil: Float64Array | null,
    veilRow: Float32Array | null,
    worse = Infinity,
  ): number {
    const { n, maintenance } = this.input;
    let horizontal = 0;
    let vertical = 0;
    let avgLit = 0;
    for (let p = 0; p < this.planes.length; p++) {
      const goal = this.planes[p]!;
      const o = p * n;
      let s = 0;
      let min = Infinity;
      let max = 0;
      for (let i = o; i < o + n; i++) {
        const v = sum[i]! + (row ? row[i]! : 0);
        s += v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const avg = s / n;
      if (!(avg > 0)) return Infinity;
      if (p === 0) avgLit = avg * maintenance;
      let plane = 0;
      for (const t of goal.targets) {
        let value = 0;
        if (t.measure === 'avg') value = avg * maintenance;
        else if (t.measure === 'min') value = min * maintenance;
        else if (t.measure === 'u2') value = min / avg;
        else value = max > 0 ? min / max : 0;
        const d = deficit(value, t);
        plane += 100 * t.weight * d * d;
      }
      // Пересвет: держать среднюю далеко выше нормы незачем.
      if (goal.waste > 0 && goal.nominal > 0) {
        const over = avgLit / (goal.nominal * (1 + this.input.policy.margin)) - 1;
        if (over > 0) plane += 10 * goal.waste * over * over;
      }
      // Ровность как отдельный мягкий мотив: работает, когда требования уже выполнены.
      let spread = 0;
      for (let i = o; i < o + n; i++) {
        const d = sum[i]! + (row ? row[i]! : 0) - avg;
        spread += d * d;
      }
      plane += (10 * this.input.policy.even * spread) / (n * avg * avg);
      if (p === 0) horizontal += plane;
      else vertical += goal.weight * plane;
      // Нижняя граница стоимости — горизонталь: по ней и обрываем счёт.
      if (horizontal > worse) return horizontal;
    }

    if (this.maur) {
      horizontal += this.maur.weight * penalty(this.maurFailures(sum, row), this.maur);
      if (horizontal > worse) return horizontal;
    }

    // Вертикальные плоскости входят в счёт со своим небольшим весом: при четырёх мачтах они
    // наводкой почти не добираются, и разменивать на них горизонталь нельзя.
    let total = horizontal + vertical;

    if (this.gr && this.base && this.base.veil > 0 && veil) {
      let peak = 0;
      for (let p = 0; p < veil.length; p++) {
        const v = veil[p]! + (veilRow ? veilRow[p]! : 0);
        if (v > peak) peak = v;
      }
      // GR = 27 + 24·lg(Lvl / Lve^0,9): растёт логарифмически от вуали и падает с ростом фона.
      const ratio = (peak / this.base.veil) / Math.pow(Math.max(avgLit, 1e-3) / this.base.avg, 0.9);
      const estimate = this.base.gr + 24 * Math.log10(Math.max(ratio, 1e-6));
      total += this.gr.weight * penalty(estimate, this.gr);
    }
    return total;
  }

  /**
   * Точки, где перепад с соседом сильнее допустимого — как maurFailures в протоколе,
   * но по текущей сумме, без пересчёта всей сцены.
   */
  private maurFailures(sum: Float64Array, row: Float32Array | null): number {
    const { nx, ny, n, norm } = this.input;
    if (nx * ny !== n) return 0;
    const ratio = norm.maur?.ratio ?? 0.5;
    const value = (i: number) => sum[i]! + (row ? row[i]! : 0);
    let failures = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v = value(j * nx + i);
        let bad = false;
        const near = i > 0 ? j * nx + i - 1 : -1;
        if (near >= 0) {
          const w = value(near);
          if (w < v * ratio || w > v * (2 - ratio)) bad = true;
        }
        if (!bad && i + 1 < nx) {
          const w = value(j * nx + i + 1);
          if (w < v * ratio || w > v * (2 - ratio)) bad = true;
        }
        if (!bad && j > 0) {
          const w = value((j - 1) * nx + i);
          if (w < v * ratio || w > v * (2 - ratio)) bad = true;
        }
        if (!bad && j + 1 < ny) {
          const w = value((j + 1) * nx + i);
          if (w < v * ratio || w > v * (2 - ratio)) bad = true;
        }
        if (bad) failures++;
      }
    }
    return failures;
  }
}

/** Относительный недочёт требования: 0 — выполнено, 1 — вдвое хуже нормы, не больше 3. */
function deficit(value: number, target: Target): number {
  const scale = Math.max(Math.abs(target.value), 1e-6);
  const d = target.kind === 'min' ? (target.value - value) / scale : (value - target.value) / scale;
  return clampDeficit(d);
}

/** Штраф за невыполненное требование. */
function penalty(value: number, target: Target): number {
  const d = deficit(value, target);
  return 100 * d * d;
}

/**
 * Наблюдатели для оценки слепящего действия — точки сетки FIFA 12 × 8, взятые с шагом stride:
 * при stride 2 это 24 точки, при 4 — шесть; реже берут на больших полях, чтобы перебор был быстрым.
 */
export function fifaViews(pitch: { cx: number; cy: number; l: number; w: number }, stride = 2): Views {
  const long = pitch.l >= pitch.w;
  const nx = long ? 12 : 8;
  const ny = long ? 8 : 12;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let j = 0; j < ny; j += stride) {
    for (let i = 0; i < nx; i += stride) {
      xs.push(pitch.cx - pitch.l / 2 + (i / (nx - 1)) * pitch.l);
      ys.push(pitch.cy - pitch.w / 2 + (j / (ny - 1)) * pitch.w);
    }
  }
  return viewsOf(xs, ys);
}
