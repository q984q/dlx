import { DEG, clamp } from './vec';

/**
 * Кривая силы света (КСС) прожектора в системе C–γ. Ось γ = 0 направлена по лучу,
 * плоскость C0 совпадает с горизонтальной осью корпуса.
 */
export interface Photometry {
  id: string;
  name: string;
  /** Откуда взята: имя файла IES, LDT или проекта. */
  source: string;
  /** Мощность, Вт. */
  power: number;
  /** Световой поток, лм. */
  flux: number;
  /** Габариты корпуса, м: по осям x, y и вдоль луча. */
  size: [number, number, number];
  /** Углы плоскостей C, градусы: от 0, без повтора 360. */
  c: number[];
  /** Углы γ, градусы. */
  g: number[];
  /** Сила света, кд/клм, построчно: сначала все γ первой плоскости C. */
  intensity: number[];
}

/** Та же кривая на равномерной сетке: так сила света по направлению находится за постоянное время. */
export interface PhotometryTable {
  readonly nC: number;
  readonly nG: number;
  readonly stepC: number;
  readonly stepG: number;
  readonly maxG: number;
  /** nC × nG, кд/клм. */
  readonly data: Float64Array;
}

const STEPS = [90, 45, 30, 22.5, 15, 10, 7.5, 5, 2.5, 2, 1, 0.5, 0.25];

function commonStep(angles: number[], span: number, finest: number): number {
  for (const s of STEPS) {
    if (s < finest) break;
    const fits = (a: number) => Math.abs(a / s - Math.round(a / s)) < 1e-4;
    if (fits(span) && angles.every(fits)) return s;
  }
  return finest;
}

const tables = new WeakMap<Photometry, PhotometryTable>();

/** Таблица для расчёта. Между углами файла значения меняются линейно, как в DIALux. */
export function tableOf(p: Photometry): PhotometryTable {
  const cached = tables.get(p);
  if (cached) return cached;

  const maxG = p.g[p.g.length - 1]!;
  const stepC = p.c.length > 1 ? commonStep(p.c, 360, 1) : 360;
  const stepG = commonStep(p.g, maxG, 0.25);
  const nC = Math.round(360 / stepC);
  const nG = Math.round(maxG / stepG) + 1;
  const data = new Float64Array(nC * nG);
  const ng = p.g.length;

  for (let i = 0; i < nC; i++) {
    const [c0, c1, fc] = bracketPeriodic(p.c, i * stepC);
    for (let j = 0; j < nG; j++) {
      const [g0, g1, fg] = bracket(p.g, Math.min(j * stepG, maxG));
      const at = (c: number, g: number) => p.intensity[c * ng + g]!;
      data[i * nG + j] =
        (at(c0, g0) * (1 - fc) + at(c1, g0) * fc) * (1 - fg) + (at(c0, g1) * (1 - fc) + at(c1, g1) * fc) * fg;
    }
  }
  const table = { nC, nG, stepC, stepG, maxG, data };
  tables.set(p, table);
  return table;
}

function bracket(angles: number[], a: number): [number, number, number] {
  if (a <= angles[0]!) return [0, 0, 0];
  let hi = 1;
  while (hi < angles.length - 1 && angles[hi]! < a) hi++;
  const lo = hi - 1;
  const d = angles[hi]! - angles[lo]!;
  return [lo, hi, d > 0 ? clamp((a - angles[lo]!) / d, 0, 1) : 0];
}

function bracketPeriodic(angles: number[], a: number): [number, number, number] {
  const n = angles.length;
  if (n === 1) return [0, 0, 0];
  const last = angles[n - 1]!;
  if (a > last) return [n - 1, 0, (a - last) / (angles[0]! + 360 - last)];
  return bracket(angles, a);
}

/** Сила света, кд/клм, по косинусу угла от оси луча и проекциям направления на оси корпуса. */
export function intensityAt(t: PhotometryTable, cosG: number, x: number, y: number): number {
  const g = Math.acos(cosG > 1 ? 1 : cosG < -1 ? -1 : cosG) / DEG;
  if (g > t.maxG + 1e-9) return 0;
  const gi = g / t.stepG;
  let j = Math.floor(gi);
  if (j > t.nG - 2) j = t.nG - 2;
  const fg = gi - j;
  let i = 0;
  let k = 0;
  let fc = 0;
  if (t.nC > 1) {
    let ci = Math.atan2(y, x) / DEG / t.stepC;
    if (ci < 0) ci += t.nC;
    i = Math.floor(ci);
    fc = ci - i;
    if (i >= t.nC) i -= t.nC;
    k = i + 1 === t.nC ? 0 : i + 1;
  }
  const a = i * t.nG + j;
  const b = k * t.nG + j;
  const d = t.data;
  return (d[a]! * (1 - fc) + d[b]! * fc) * (1 - fg) + (d[a + 1]! * (1 - fc) + d[b + 1]! * fc) * fg;
}

export interface PhotometrySummary {
  /** Наибольшая сила света, кд/клм. */
  peak: number;
  /** Полный угол по уровню 50 % и 10 % от максимума, градусы: в плоскости C0–C180 и C90–C270. */
  beam50: [number, number];
  beam10: [number, number];
  /** Поток по кривой на 1000 лм паспортных: близко к 1000, если файл не испорчен. */
  integral: number;
  /** Светоотдача, лм/Вт. */
  efficacy: number;
}

const summaries = new WeakMap<Photometry, PhotometrySummary>();

export function summarize(p: Photometry): PhotometrySummary {
  const cached = summaries.get(p);
  if (cached) return cached;
  const t = tableOf(p);
  let peak = 0;
  for (const v of t.data) if (v > peak) peak = v;

  // Поток: точный интеграл sinγ на каждом шаге при линейной силе света.
  let integral = 0;
  for (let i = 0; i < t.nC; i++) {
    for (let j = 0; j < t.nG - 1; j++) {
      const a = j * t.stepG * DEG;
      const b = (j + 1) * t.stepG * DEG;
      const ia = t.data[i * t.nG + j]!;
      const ib = t.data[i * t.nG + j + 1]!;
      const slope = (ib - ia) / (b - a);
      const primitive = (g: number) => -(ia + slope * (g - a)) * Math.cos(g) + slope * Math.sin(g);
      integral += (primitive(b) - primitive(a)) * ((2 * Math.PI) / t.nC);
    }
  }

  const width = (level: number, c: number) => halfWidth(t, c, peak * level) + halfWidth(t, c + 180, peak * level);
  const summary: PhotometrySummary = {
    peak,
    beam50: [width(0.5, 0), width(0.5, 90)],
    beam10: [width(0.1, 0), width(0.1, 90)],
    integral,
    efficacy: p.power > 0 ? p.flux / p.power : 0,
  };
  summaries.set(p, summary);
  return summary;
}

/** Угол от оси, на котором сила света падает до уровня level. */
function halfWidth(t: PhotometryTable, c: number, level: number): number {
  const x = Math.cos(c * DEG);
  const y = Math.sin(c * DEG);
  let last = 0;
  for (let g = 0; g <= t.maxG; g += 0.1) {
    if (intensityAt(t, Math.cos(g * DEG), x, y) >= level) last = g;
  }
  return last;
}
