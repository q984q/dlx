import type { Hall, HallWindows, Mount, Rect } from './project.ts';
import { findSport } from './sports.ts';

/**
 * Зал над площадкой.
 *
 * Светотехника в зале отличается от открытой площадки не расчётом, а постановкой:
 * прожекторы не на мачтах, а на стенах или на своде, и высота ограничена перекрытием.
 * Поэтому расчёт остаётся прежним (он и так считает по точкам установки), а зал задаёт
 * геометрию помещения, предел высоты и то, что рисовать в 3D и на плане.
 *
 * Высоты по умолчанию взяты из практики школьных и клубных залов: футзал — 8 м
 * (по FIVB/ФИФА для мини-футбола минимальная высота потолка 7 м над площадкой),
 * баскетбол и волейбол — 9 м, гандбол — 10 м. Это разумная типовая высота, а не
 * требование нормы: если в задании другой потолок, её меняют в свойствах.
 */

/** Типовая высота до потолка по виду объекта, м. */
export const HALL_HEIGHT: Record<string, number> = {
  futsal: 8,
  basketball: 9,
  'basketball-open': 9,
  volleyball: 9,
  'volleyball-open': 9,
  handball: 10,
  tennis: 10,
};

/** Минимальная высота, при которой прожектор ещё влезает под перекрытие, м. */
export const MIN_HALL = 4;

/** Насколько прожектор ниже перекрытия: подвес, кронштейн, обслуживание. */
export const MOUNT_GAP = 1.5;

export const MOUNTS: { id: Mount; name: string; hint: string }[] = [
  { id: 'mast', name: 'На мачтах', hint: 'Опоры от пола: открытая площадка или высокий зал с мачтами' },
  { id: 'wall', name: 'На стенах', hint: 'Кронштейны на стенах: зал высотой 8 м и меньше, верхнебоковой свет' },
  { id: 'ceiling', name: 'На своде', hint: 'Подвесы к потолку или своду над площадкой' },
];

export function hallHeightFor(sportId: string, place?: 'hall' | 'outdoor'): number {
  const sport = findSport(sportId);
  const where = place ?? sport.place;
  return HALL_HEIGHT[sport.id] ?? (where === 'hall' ? 8 : 0);
}

/** Окна по умолчанию: лента остекления по длинным стенам на уровне 1…4 м. */
export function defaultWindows(): HallWindows {
  return { sides: { near: true, far: true, left: false, right: false }, sill: 1, top: 4 };
}

/** Зал по умолчанию для вида: у залов он есть всегда, у открытых площадок — только если задан. */
export function hallOf(project: { sport?: string; hall?: Hall }): Hall | null {
  if (project.hall) return project.hall;
  const sport = findSport(project.sport);
  if (sport.place !== 'hall') return null;
  return { h: hallHeightFor(sport.id, 'hall'), kind: 'flat', mount: 'ceiling' };
}

/** Новый зал для вида: высота по виду, крепление на своде, окна по длинным стенам. */
export function makeHall(sportId: string): Hall {
  return { h: hallHeightFor(sportId, 'hall'), kind: 'flat', mount: 'ceiling', windows: defaultWindows() };
}

/**
 * Высота перекрытия над точкой (x, y) — в мировых координатах проекта.
 *
 * У плоского зала она одна на всё помещение. У свода это круговой сегмент поперёк
 * длинной оси: от вертикальной стены `wall` дуга идёт до конька `h`. Радиус считается
 * по пролёту и подъёму, поэтому свод 110 × 70 × 20 м получается таким же пологим,
 * как настоящий надувной.
 */
export function roofAt(hall: Hall, hall_rect: Rect, x: number, y: number): number {
  if (hall.kind !== 'dome') return hall.h;
  const along = hall_rect.l >= hall_rect.w;
  const span = (along ? hall_rect.w : hall_rect.l) / 2;
  const wall = Math.min(hall.wall ?? 2, hall.h * 0.5);
  const rise = Math.max(0.3, hall.h - wall);
  const a = Math.max(0.5, span);
  const R = (a * a + rise * rise) / (2 * rise);
  const across = along ? Math.abs(y - hall_rect.cy) : Math.abs(x - hall_rect.cx);
  const t = Math.min(a, across);
  const arch = Math.sqrt(Math.max(0, R * R - t * t)) - (R - rise);
  return wall + Math.max(0, arch);
}

/** Высота, на которой висят прожекторы: под перекрытием с зазором, но не ниже 3 м. */
export function mountHeight(hall: Hall): number {
  return Math.max(3, Math.round((hall.h - MOUNT_GAP) * 10) / 10);
}

/** Влезает ли прожектор заданной высоты под перекрытие. */
export function fitsUnderRoof(hall: Hall, h: number, x: number, y: number, rect: Rect): boolean {
  return h <= roofAt(hall, rect, x, y) - 0.4;
}

/** Что писать про крепление в отчёте и подсказках. */
export function mountName(mount: Mount): string {
  return MOUNTS.find((m) => m.id === mount)?.name ?? 'На мачтах';
}
