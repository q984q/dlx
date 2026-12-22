import { hallOf, roofAt } from './hall';
import type { Project } from './project';

/**
 * Переотражённый свет: метод раздельного потока (split flux).
 *
 * Прямой расчёт в программе считает только свет от прожектора до точки. В зале часть потока
 * падает на пол, стены и свод и после отражения возвращается на площадку. Оцениваем эту добавку
 * классической формулой равноярких поверхностей:
 *
 *     E_отр = Φ · ρ / (A · (1 − ρ)),
 *
 * где Φ — поток всех прожекторов с коэффициентом эксплуатации, A — суммарная площадь
 * поверхностей помещения, ρ — средневзвешенный коэффициент отражения. Это не трассировка лучей:
 * добавка выходит равномерной по площадке, поэтому светлее становится прежде всего тёмное.
 *
 * Коэффициенты отражения взяты из СН РК 2.04-05-2002\* для общественных зданий: стены 0,50,
 * потолок 0,70. Пол спортивного зала — 0,20 (специальное покрытие, тёмное).
 */

/** Коэффициенты отражения поверхностей зала. */
export const RHO = { floor: 0.2, walls: 0.5, ceiling: 0.7 } as const;

export interface RoomSurfaces {
  /** Площадь пола, м². */
  floor: number;
  /** Площадь стен с учётом проёмов (проёмы не вычитаем: стекло тоже отражает). */
  walls: number;
  /** Площадь потолка или свода, м². */
  ceiling: number;
  /** Суммарная площадь, м². */
  total: number;
  /** Средневзвешенный коэффициент отражения. */
  rho: number;
}

/**
 * Площади поверхностей помещения. У свода длина дуги считается по радиусу кругового сегмента,
 * поэтому площадь получается больше плоского потолка — и добавка меньше.
 */
export function surfacesOf(project: Project): RoomSurfaces | null {
  const hall = hallOf(project);
  if (!hall) return null;
  const g = project.ground;
  const floor = g.l * g.w;
  const walls = 2 * (g.l + g.w) * Math.min(hall.h, roofAt(hall, g, g.cx, g.cy - g.w / 2));
  let ceiling = floor;
  if (hall.kind === 'dome') {
    // Длина дуги сегмента: R·2·asin(a/R), где a — половина пролёта, R — радиус свода.
    const a = g.w / 2;
    const rise = Math.max(0.5, hall.h - Math.min(hall.wall ?? 0, hall.h * 0.5));
    const r = (a * a + rise * rise) / (2 * rise);
    const arc = 2 * r * Math.asin(Math.min(1, a / r));
    ceiling = arc * g.l;
  }
  const total = floor + walls + ceiling;
  const rho = total > 0 ? (floor * RHO.floor + walls * RHO.walls + ceiling * RHO.ceiling) / total : 0;
  return { floor, walls, ceiling, total, rho };
}

export interface Indirect {
  /** Добавка на горизонтальную плоскость, лк. */
  horizontal: number;
  /** Добавка на вертикальные плоскости, лк: примерно половина горизонтальной. */
  vertical: number;
  /** Во сколько раз выросла освещённость примой части. */
  share: number;
  surfaces: RoomSurfaces;
}

/** Сколько света возвращают поверхности. `flux` — поток всех прожекторов, лм (с эксплуатацией). */
export function indirectOf(project: Project, flux: number, directAverage: number): Indirect | null {
  const surfaces = surfacesOf(project);
  if (!surfaces || surfaces.total <= 0 || flux <= 0) return null;
  const { rho, total } = surfaces;
  if (rho <= 0.01 || rho >= 0.95) return null;
  const horizontal = (flux * rho) / (total * (1 - rho));
  return {
    horizontal,
    vertical: horizontal * 0.5,
    share: directAverage > 0 ? horizontal / directAverage : 0,
    surfaces,
  };
}
