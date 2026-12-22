import type { Project, Stands } from './project.ts';

/**
 * Трибуны вокруг поля: вдоль бровок и, если отмечено, за воротами.
 *
 * Высота трибуны — это число рядов, умноженное на подъём ряда; в свойствах проекта её можно
 * задать и напрямую, тогда подъём пересчитывается. Полосы считаются в одном месте, чтобы
 * 3D, план, отчёт и расчёт тени показывали одно и то же.
 */

export type StandSide = 'near' | 'far' | 'left' | 'right';

/** Умолчания: восемь рядов по 0,9 м с подъёмом 0,4 м в восьми метрах от бровки. */
export const STANDS_DEFAULT: Stands = { rows: 8, tread: 0.9, rise: 0.4, gap: 8, behindGoals: false };

/** Высота трибуны: верх последнего ряда, м. */
export const standHeight = (s: Stands): number => s.rows * s.rise;

/** Глубина трибуны: от первого ряда до последнего, м. */
export const standDepth = (s: Stands): number => s.rows * s.tread;

/** Насколько трибуна отодвинута от бровки: наружная кромка, м. */
export const standOuter = (s: Stands): number => s.gap + standDepth(s);

/** Трибуны проекта с подстановкой умолчаний: у старых файлов поля «за воротами» нет. */
export function standsOf(project: { stands?: Stands | null }): Stands {
  const s = project.stands;
  if (!s) return { ...STANDS_DEFAULT };
  return {
    ...STANDS_DEFAULT,
    ...s,
    rows: s.rows >= 1 ? s.rows : STANDS_DEFAULT.rows,
    rise: s.rise > 0 ? s.rise : STANDS_DEFAULT.rise,
  };
}

/** Полоса трибуны на плане: прямоугольник в мировых координатах. */
export interface StandBand {
  side: StandSide;
  /** Нижний левый и верхний правый угол полосы, м. */
  from: [number, number];
  to: [number, number];
  /** Верх последнего ряда, м. */
  top: number;
  /** Вдоль какой оси идёт полоса: длинная — вдоль x, за воротами — вдоль y. */
  along: 'x' | 'y';
  /** Подпись для плана. */
  name: string;
}

/**
 * Полосы трибун. Длинные идут на пять метров за углы поля, за воротами — на столько же за
 * лицевые линии; при малом отступе выступ уменьшается, чтобы полосы не наезжали друг на друга.
 */
export function standBands(project: Project): StandBand[] {
  const s = project.stands;
  if (!s || s.rows < 1) return [];
  const { pitch } = project;
  const innerW = pitch.w / 2 + s.gap;
  const innerL = pitch.l / 2 + s.gap;
  const outerW = innerW + standDepth(s);
  const outerL = innerL + standDepth(s);
  const top = standHeight(s);
  const aheadX = Math.min(5, s.gap);
  const aheadY = Math.min(5, s.gap);
  const out: StandBand[] = [
    {
      side: 'near',
      from: [pitch.cx - pitch.l / 2 - aheadX, pitch.cy - outerW],
      to: [pitch.cx + pitch.l / 2 + aheadX, pitch.cy - innerW],
      top,
      along: 'x',
      name: `трибуны, ${s.rows} рядов`,
    },
    {
      side: 'far',
      from: [pitch.cx - pitch.l / 2 - aheadX, pitch.cy + innerW],
      to: [pitch.cx + pitch.l / 2 + aheadX, pitch.cy + outerW],
      top,
      along: 'x',
      name: `трибуны, ${s.rows} рядов`,
    },
  ];
  if (s.behindGoals) {
    out.push(
      {
        side: 'left',
        from: [pitch.cx - outerL, pitch.cy - pitch.w / 2 - aheadY],
        to: [pitch.cx - innerL, pitch.cy + pitch.w / 2 + aheadY],
        top,
        along: 'y',
        name: `за воротами, ${s.rows} рядов`,
      },
      {
        side: 'right',
        from: [pitch.cx + innerL, pitch.cy - pitch.w / 2 - aheadY],
        to: [pitch.cx + outerL, pitch.cy + pitch.w / 2 + aheadY],
        top,
        along: 'y',
        name: `за воротами, ${s.rows} рядов`,
      },
    );
  }
  return out;
}

/** Стоит ли точка в полосе трибуны: по этому проверяются опоры и тень. */
export function inStand(bands: StandBand[], x: number, y: number, pad = 0.5): boolean {
  return bands.some((b) => x >= b.from[0] - pad && x <= b.to[0] + pad && y >= b.from[1] - pad && y <= b.to[1] + pad);
}

/** Сколько полос трибун: две вдоль бровок или четыре с трибунами за воротами. */
export const standBandCount = (s: Stands): number => (s.behindGoals ? 4 : 2);
