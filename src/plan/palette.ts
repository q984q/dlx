export type Rgb = readonly [number, number, number];

/** Шкала освещённости: от ночного поля через синий и зелёный к тёплому белому. Светлота растёт монотонно. */
const STOPS: [number, Rgb][] = [
  [0, [20, 28, 38]],
  [0.1, [24, 50, 92]],
  [0.25, [27, 88, 134]],
  [0.4, [26, 130, 128]],
  [0.55, [58, 165, 95]],
  [0.7, [143, 194, 66]],
  [0.85, [240, 211, 72]],
  [1, [255, 246, 212]],
];

export function ramp(t: number): Rgb {
  const v = Math.min(1, Math.max(0, t));
  let i = 1;
  while (i < STOPS.length - 1 && STOPS[i]![0] < v) i++;
  const [t0, a] = STOPS[i - 1]!;
  const [t1, b] = STOPS[i]!;
  const k = (v - t0) / (t1 - t0);
  return [0, 1, 2].map((c) => Math.round(a[c]! + (b[c]! - a[c]!) * k)) as unknown as Rgb;
}

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [0, 1, 2].map((c) => Math.round(a[c]! * (1 - k) + b[c]! * k)) as unknown as Rgb;
export const css = ([r, g, b]: Rgb, alpha = 1): string => (alpha === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`);

export type ThemeName = 'night' | 'paper';

/** Цвета полос: первая — ниже первого уровня, дальше по одной на уровень. */
export function bandColors(count: number, theme: ThemeName): Rgb[] {
  return Array.from({ length: count + 1 }, (_, i) => {
    const c = ramp(count === 0 ? 0 : i / count);
    return theme === 'paper' ? mix(c, [255, 255, 255], i === 0 ? 0.88 : 0.5) : c;
  });
}

export const isLight = ([r, g, b]: Rgb): boolean => 0.2126 * r + 0.7152 * g + 0.0722 * b > 118;

export interface Theme {
  background: string;
  ground: string;
  turf: string;
  turfStripe: string;
  /** Покрытие зала: доски. */
  court: string;
  /** Открытая площадка без газона: тартан, хард. */
  hard: string;
  chalk: string;
  chalkEdge: string;
  ink: string;
  inkHalo: string;
  ray: string;
  aim: string;
  pick: string;
  pickSoft: string;
  mast: string;
  mastEdge: string;
  contour: string;
}

export const THEMES: Record<ThemeName, Theme> = {
  night: {
    background: '#0c1218',
    ground: '#141c26',
    turf: '#1c4a31',
    turfStripe: '#205438',
    court: '#8a6236',
    hard: '#33465a',
    chalk: 'rgb(255 255 255 / 0.92)',
    chalkEdge: 'rgb(8 14 20 / 0.45)',
    ink: '#f3f6f1',
    inkHalo: '#0c1218',
    ray: 'rgb(255 255 255 / 0.2)',
    aim: 'rgb(255 255 255 / 0.85)',
    pick: '#ff4fa0',
    pickSoft: 'rgb(255 79 160 / 0.2)',
    mast: '#f3f6f1',
    mastEdge: '#0c1218',
    contour: 'rgb(6 12 18 / 0.55)',
  },
  paper: {
    background: '#ffffff',
    ground: '#eef1ee',
    turf: '#dfeadf',
    turfStripe: '#d6e4d7',
    court: '#e3d3b8',
    hard: '#cfd8dd',
    chalk: 'rgb(20 34 26 / 0.85)',
    chalkEdge: 'rgb(255 255 255 / 0.6)',
    ink: '#14221a',
    inkHalo: '#ffffff',
    ray: 'rgb(20 34 26 / 0.22)',
    aim: 'rgb(20 34 26 / 0.8)',
    pick: '#c4006a',
    pickSoft: 'rgb(196 0 106 / 0.12)',
    mast: '#14221a',
    mastEdge: '#ffffff',
    contour: 'rgb(20 34 26 / 0.5)',
  },
};
