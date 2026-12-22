import type { CalcGrid, Project, Rect } from './project.ts';

/**
 * Вид объекта: что за площадка и где она стоит.
 *
 * «Светополе» начиналось с футбольного поля, но расчёт прямой светимости от вида почти не
 * зависит: важны размеры площадки, сетка обмера и требования класса. Вид задаёт именно их:
 * площадь по линиям (PA), площадь с зоной безопасности (TA), сетку расчёта и таблицу классов.
 *
 * Значения классов взяты из EN 12193:2018 — по публичным выдержкам таблиц стандарта (несколько
 * независимых источников сходятся). Перед сдачей документации их надо сверить с официальным
 * текстом нормы: у каждого семейства в подсказке это написано. Требования федераций (FIBA, FIVB,
 * ITF, КФФ) идут поверх стандарта и имеют приоритет.
 */

export type Place = 'outdoor' | 'hall';

/** Класс освещённости вида: средняя на площадке, равномерность, слепящее действие. */
export interface SportClass {
  /** i, ii, iii — классы EN 12193. */
  id: 'i' | 'ii' | 'iii';
  name: string;
  scope: string;
  /** Поддерживаемая средняя горизонтальная освещённость на PA, лк. */
  eh: number;
  /** Eмин/Eср. */
  u2: number;
  /** Предельный GR; у залов не задаётся — там норма ограничивает слепящее действие иначе. */
  gr?: number;
}

export interface Sport {
  id: string;
  name: string;
  place: Place;
  /** Игровая площадь по линиям, м: длина и ширина. */
  pa: { l: number; w: number };
  /** Площадь с зоной безопасности, если норматив её задаёт. */
  ta?: { l: number; w: number };
  /** Семейство норм этого вида. */
  family: string;
  source: string;
  note?: string;
  /** Классы EN 12193; у футбола свои нормы (КФФ, УЕФА, FIFA, СП), поэтому список пуст. */
  classes: readonly SportClass[];
}

const SCOPE = {
  i: 'Соревнования высшего уровня: международные и национальные, много зрителей и большие расстояния',
  ii: 'Региональные и клубные соревнования, соревнования среднего уровня',
  iii: 'Тренировки, школа, любительский спорт, соревнования низкого уровня',
} as const;

const hallClasses: readonly SportClass[] = [
  { id: 'i', name: 'Класс I', scope: SCOPE.i, eh: 750, u2: 0.7 },
  { id: 'ii', name: 'Класс II', scope: SCOPE.ii, eh: 500, u2: 0.7 },
  { id: 'iii', name: 'Класс III', scope: SCOPE.iii, eh: 200, u2: 0.5 },
];

const outdoorClasses = (eh: [number, number, number], u2: [number, number, number], gr: [number, number, number]): readonly SportClass[] => [
  { id: 'i', name: 'Класс I', scope: SCOPE.i, eh: eh[0], u2: u2[0], gr: gr[0] },
  { id: 'ii', name: 'Класс II', scope: SCOPE.ii, eh: eh[1], u2: u2[1], gr: gr[1] },
  { id: 'iii', name: 'Класс III', scope: SCOPE.iii, eh: eh[2], u2: u2[2], gr: gr[2] },
];

const HALL_NOTE =
  'EN 12193:2018 по публичным выдержкам таблиц. В зале норма ограничивает слепящее действие иначе, чем уличный GR, поэтому GR здесь не проверяется. Перед сдачей сверьте значения с официальным текстом нормы.';
const OUTDOOR_NOTE =
  'EN 12193:2018 по публичным выдержкам таблиц. Открытые площадки: Eср на игровой площади и равномерность Eмин/Eср, слепящее действие — GR по CIE 112. Перед сдачей сверьте значения с официальным текстом нормы.';

export const SPORTS: readonly Sport[] = [
  {
    id: 'football',
    name: 'Футбол',
    place: 'outdoor',
    pa: { l: 105, w: 68 },
    family: 'Футбол',
    source: 'КФФ, УЕФА, FIFA, EN 12193, СП 440',
    note: 'Требования футбола заведены отдельными семействами: КФФ, УЕФА, FIFA, EN 12193 и СП 440.',
    classes: [],
  },
  {
    id: 'futsal',
    name: 'Футзал (мини-футбол)',
    place: 'hall',
    pa: { l: 40, w: 20 },
    family: 'EN 12193 · футзал, зал',
    source: 'EN 12193:2018, зал: командные игры с мячом',
    note: HALL_NOTE,
    classes: hallClasses,
  },
  {
    id: 'basketball',
    name: 'Баскетбол, зал',
    place: 'hall',
    pa: { l: 28, w: 15 },
    ta: { l: 32, w: 19 },
    family: 'EN 12193 · баскетбол, зал',
    source: 'EN 12193:2018, зал: баскетбол (данные FIBA по этой же норме)',
    note: HALL_NOTE,
    classes: hallClasses,
  },
  {
    id: 'volleyball',
    name: 'Волейбол, зал',
    place: 'hall',
    pa: { l: 18, w: 9 },
    ta: { l: 24, w: 15 },
    family: 'EN 12193 · волейбол, зал',
    source: 'EN 12193:2018, зал: командные игры с мячом',
    note: HALL_NOTE,
    classes: hallClasses,
  },
  {
    id: 'handball',
    name: 'Гандбол, зал',
    place: 'hall',
    pa: { l: 40, w: 20 },
    family: 'EN 12193 · гандбол, зал',
    source: 'EN 12193:2018, зал: командные игры с мячом',
    note: HALL_NOTE,
    classes: hallClasses,
  },
  {
    id: 'basketball-open',
    name: 'Баскетбол, открытый',
    place: 'outdoor',
    pa: { l: 28, w: 15 },
    ta: { l: 32, w: 19 },
    family: 'EN 12193 · баскетбол, открытый',
    source: 'EN 12193:2018, открытая площадка 28 × 15 м',
    note: OUTDOOR_NOTE,
    classes: outdoorClasses([500, 200, 75], [0.7, 0.6, 0.5], [50, 50, 55]),
  },
  {
    id: 'volleyball-open',
    name: 'Волейбол, открытый',
    place: 'outdoor',
    pa: { l: 18, w: 9 },
    ta: { l: 24, w: 15 },
    family: 'EN 12193 · волейбол, открытый',
    source: 'EN 12193:2018, открытая площадка',
    note: OUTDOOR_NOTE,
    classes: outdoorClasses([500, 200, 75], [0.7, 0.6, 0.5], [50, 50, 55]),
  },
  {
    id: 'tennis',
    name: 'Теннис, открытый',
    place: 'outdoor',
    pa: { l: 23.77, w: 10.97 },
    ta: { l: 36, w: 18 },
    family: 'EN 12193 · теннис, открытый',
    source: 'EN 12193:2018, открытый корт (парная площадка по линиям и зона 36 × 18 м)',
    note: OUTDOOR_NOTE,
    classes: outdoorClasses([500, 300, 200], [0.7, 0.7, 0.6], [50, 50, 55]),
  },
];

export const SPORT_DEFAULT = 'football';

export function findSport(id: string | undefined): Sport {
  return SPORTS.find((s) => s.id === id) ?? SPORTS[0]!;
}

/** Вид объекта проекта; старые файлы без вида считаются футболом. */
export const sportOf = (p: Project): Sport => findSport(p.sport);

export const sportsOf = (place: Place): Sport[] => SPORTS.filter((s) => s.place === place);

/** Сетка расчёта по площадке: шаг около 4 м, но не меньше трёх точек по стороне. */
export function gridFor(sport: Sport): { nx: number; ny: number } {
  return {
    nx: Math.max(3, Math.round(sport.pa.l / 4) + 1),
    ny: Math.max(3, Math.round(sport.pa.w / 4) + 1),
  };
}

/** Класс по умолчанию, когда вид меняется: обычно проектируют под II класс. */
export const defaultNormOf = (sport: Sport): string => (sport.classes.length ? `${sport.id}-ii` : 'en-2');

/** Сетка «на этой же площадке»: у файлов DIALux центр бывает сдвинут на микрон, сравниваем с допуском. */
const sameRect = (a: Rect, b: Rect): boolean =>
  Math.abs(a.cx - b.cx) < 0.01 && Math.abs(a.cy - b.cy) < 0.01 && Math.abs(a.l - b.l) < 0.01 && Math.abs(a.w - b.w) < 0.01;

/**
 * Переключение вида: площадка получает размеры вида, сетка — свои точки, норма — класс вида.
 * Мачты остаются на месте: их расставляет человек, а не вид.
 */
export function applySport(project: Project, id: string): Project {
  const sport = findSport(id);
  const before = sportOf(project);
  if (sport.id === before.id) return project;
  const pitch: Rect = { ...project.pitch, l: sport.pa.l, w: sport.pa.w };
  const { nx, ny } = gridFor(sport);
  const football = sport.id === 'football';
  const grids = project.grids.map((g): CalcGrid => {
    if (!sameRect(g.rect, project.pitch)) return g;
    const { dialux: _dropped, ...rest } = g;
    // У нового вида своя сетка по центрам ячеек: «96 точек по линиям» — это футбольный обмер.
    return { ...rest, rect: { ...pitch }, nx, ny, edge: football ? rest.edge : false };
  });
  // В зале освещаемая территория — это пол зала: площадка с зоной безопасности, а не «участок».
  const ground =
    sport.place === 'hall'
      ? {
          ...project.ground,
          l: Math.max(sport.ta?.l ?? sport.pa.l + 2, sport.pa.l + 2),
          w: Math.max(sport.ta?.w ?? sport.pa.w + 2, sport.pa.w + 2),
        }
      : {
          ...project.ground,
          l: Math.max(4, project.ground.l + pitch.l - project.pitch.l),
          w: Math.max(4, project.ground.w + pitch.w - project.pitch.w),
        };
  const normId = sport.classes.length === 0 && before.classes.length > 0 ? defaultNormOf(sport) : project.normId;
  // Смена вида меняет и класс: у каждого вида своя таблица, старый идентификатор к ней не относится.
  const nextNorm = sport.classes.length && !sport.classes.some((c) => `${sport.id}-${c.id}` === project.normId) ? defaultNormOf(sport) : normId;
  return { ...project, sport: sport.id, pitch, ground, grids, normId: nextNorm };
}
