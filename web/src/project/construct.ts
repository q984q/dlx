/**
 * Сборка объекта из ответов конструктора: размеры, норма, опоры, ограждение.
 *
 * Раньше «Новая площадка» давала пустое поле, а вид спорта выбирался одним селектом — и человек
 * оставался один на один с пустым планом и вопросом «а сколько мачт и какой прожектор». Теперь
 * конструктор спрашивает по шагам, а здесь из ответов собирается проект, который сразу можно считать:
 * мачты стоят там, где им сказано, прожекторы на них висят, прицелы расставлены автоматически
 * (`addMast` режет поле между опорами), норма выбрана, забор отмечен.
 *
 * Забор на расчёт не влияет: он стоит на земле по периметру, тени от него в сетке не считаются.
 */
import { lampsByFlux, TYPICAL } from '../design/library';
import { mastSpots, placeMasts, type MastScheme } from '../design/mounting';
import { sportClassFigures, sportById, CLASSES, type SportClass } from '../calc/sports';
import { markingOfSport } from '../render/markings';
import { standardFor } from '../calc/standards';
import type { LumType, Project, Room } from '../model';
import { addMast, newProject } from './edit';
import { placeLuminaires, roomProject, usualPlacement } from './room';

export type Surface = NonNullable<Project['surface']>;

/** Покрытия, которые знает 3D и расчёт (render3d/surfaces). */
export const SURFACES: { id: Surface; name: string }[] = [
  { id: 'grass', name: 'Трава' },
  { id: 'tartan', name: 'Тартан' },
  { id: 'asphalt', name: 'Асфальт' },
  { id: 'concrete', name: 'Бетон' },
  { id: 'parquet', name: 'Паркет' },
  { id: 'ice', name: 'Лёд' },
];

/** Забор по периметру: высота в метрах, 0 — без забора. */
export const FENCES: { height: number; name: string; about: string }[] = [
  { height: 0, name: 'Без забора', about: 'открытая площадка' },
  { height: 2, name: '2 м', about: 'сетка, мяч уходит' },
  { height: 3, name: '3 м', about: 'сетка-рабица' },
  { height: 4, name: '4 м', about: 'мяч не улетает' },
];

/** Обычное покрытие для вида спорта. */
const surfaceOf = (sport: string): Surface =>
  sport === 'hockey' ? 'tartan' : sport === 'swimming' ? 'concrete' : sport === 'basketball' || sport === 'volleyball' ? 'tartan' : 'grass';

export interface PitchPlan {
  /** Вид спорта из calc/sports. */
  sport: string;
  length: number;
  width: number;
  /** Норма, по которой объект будет проверяться: `en-<вид>-<класс>`. */
  standard: string;
  surface: Surface;
  /** Вынос опор от кромки поля, м. */
  runoff: number;
  /** Высота забора, м; 0 — без забора. */
  fence: number;
  scheme: MastScheme;
  /** Сколько мачт ставить. */
  masts: number;
  /** Высота установки прожекторов, м. */
  height: number;
  /** Прожекторов на каждой мачте. */
  perMast: number;
  type: LumType;
}

export interface RoomPlan {
  room: Room;
  standard: string;
  cols: number;
  rows: number;
  /** Высота подвеса светильников, м. */
  height: number;
  type: LumType;
  name?: string;
}

export type SitePlan = { kind: 'pitch'; pitch: PitchPlan } | { kind: 'room'; room: RoomPlan };

/** Прожекторы для площадки: только уличные типовые (у помещения — свои). */
export const pitchTypes = (all: LumType[]) => all.filter((t) => !t.id.startsWith('indoor-'));
/** Светильники для помещения. */
export const roomTypes = (all: LumType[]) => all.filter((t) => t.id.startsWith('indoor-'));

/** Где встанут мачты по плану: в координатах поля, с выносом и высотой. */
export function mastPoints(plan: PitchPlan) {
  const spots = mastSpots({ length: plan.length, width: plan.width, runoff: plan.runoff, scheme: plan.scheme, count: plan.masts });
  return placeMasts(spots, [], { length: plan.length, width: plan.width }, plan.height);
}

/**
 * Высота опор по правилу EN 12193: угол между горизонтом и линией от прожектора к центру поля —
 * не меньше 25°. Считается по тем точкам, где мачты встанут на самом деле, поэтому большой вынос
 * поднимает опоры, а не оставляет их на прежней высоте.
 */
export function heightAdvice(plan: PitchPlan): number {
  const spots = mastSpots({ length: plan.length, width: plan.width, runoff: plan.runoff, scheme: plan.scheme, count: plan.masts });
  if (!spots.length) return plan.height;
  const lowest = plan.length >= 60 ? 15 : 8;
  const need = Math.max(...spots.map((s) => Math.hypot(s.x, s.y) * Math.tan((25 * Math.PI) / 180)));
  return Math.min(45, Math.max(lowest, Math.ceil(need)));
}

/** Сколько прожекторов на мачту просит норма, если считать по световому потоку. */
export function lampAdvice(plan: PitchPlan): number {
  const std = standardFor(plan.standard);
  if (!std) return plan.perMast;
  const total = lampsByFlux(std, plan.length * plan.width, plan.type, 0.8);
  return Math.max(1, Math.min(16, Math.ceil(total / Math.max(1, plan.masts))));
}

/** Что просит норма: люксы и равномерность выбранного класса. */
export function normFigures(plan: PitchPlan) {
  const std = standardFor(plan.standard);
  return { lx: std?.eh.avg ?? 0, u0: std?.eh.u2, gr: std?.gr };
}

/** Норма вида спорта и класса: класс III, II или I. */
export const standardForClass = (sport: string, cls: SportClass) => `en-${sport}-${cls}`;

/** План по умолчанию: размеры по правилам вида, класс II, четыре мачты. */
export function defaultPitch(sportId = 'football', types: LumType[] = []): PitchPlan {
  const sport = sportById(sportId) ?? sportById('football')!;
  const big = sport.length >= 60;
  const pool = pitchTypes(types.length ? types : TYPICAL);
  const type = pool.find((t) => t.id === (big ? 'typical-600-30' : 'typical-300-40')) ?? pool[0];
  const draft: PitchPlan = {
    sport: sport.id,
    length: sport.length,
    width: sport.width,
    standard: standardForClass(sport.id, 2),
    surface: surfaceOf(sport.id),
    runoff: big ? 6 : 2,
    fence: big ? 2 : 0,
    scheme: big ? 'sides' : 'corners',
    masts: 4,
    height: 15,
    perMast: 2,
    type,
  };
  const height = heightAdvice(draft);
  const withHeight = { ...draft, height };
  return { ...withHeight, perMast: lampAdvice(withHeight) };
}

/** План помещения по умолчанию: ряды и подвес по обычной расстановке. */
export function defaultRoom(room: Room, standard: string, types: LumType[] = []): RoomPlan {
  const pool = roomTypes(types.length ? types : TYPICAL);
  // Офисный 36 Вт для низкой комнаты, зальный — для высокого зала: подвес решает, что туда влезет.
  const type = pool.find((t) => t.id === (room.height > 6 ? 'indoor-150' : 'indoor-36')) ?? pool[0];
  const place = usualPlacement(room, type);
  return { room, standard, cols: place.cols, rows: place.rows, height: place.height, type };
}

/** Средняя освещённость, которую даст план, по потоку: E = N·Ф·КЭ·U / A. */
export function estimate(plan: PitchPlan): { count: number; flux: number; power: number; lux: number } {
  const count = plan.masts * plan.perMast;
  const flux = count * plan.type.flux;
  const power = count * plan.type.power;
  // 0,8 — КЭ, 0,35 — доля потока, попадающая на поле: грубая оценка, точное число даёт расчёт.
  const lux = plan.length > 0 && plan.width > 0 ? (flux * 0.8 * 0.35) / (plan.length * plan.width) : 0;
  return { count, flux, power, lux };
}

/** Проект площадки из ответов конструктора: размеры, норма, мачты с прожекторами, забор. */
export function buildPitch(plan: PitchPlan): Project {
  const sport = sportById(plan.sport);
  const name = sport ? sport.name.split(',')[0] : 'Новая площадка';
  const base = newProject(plan.length, plan.width, [plan.type]);
  const fence = plan.fence > 0 ? { height: plan.fence, distance: Math.max(1, Math.round(plan.runoff * 10) / 10) } : undefined;
  let project: Project = {
    ...base,
    name,
    sport: plan.sport,
    marking: markingOfSport(plan.sport),
    surface: plan.surface,
    standard: plan.standard,
    ...(fence ? { fence } : {}),
  };
  // Каждая мачта получает свой участок поля: `addMast` режет поле между опорами и наводит прожекторы.
  for (const spot of mastPoints(plan)) {
    project = addMast(project, spot.x, spot.y, spot.z, plan.type, plan.perMast).project;
  }
  return project;
}

/** Проект помещения из ответов конструктора: ряды светильников под потолком и норма. */
export function buildRoom(plan: RoomPlan): Project {
  const base = roomProject(plan.room, [plan.type], plan.name ?? 'Новое помещение');
  const lit = placeLuminaires(base, plan.room, { cols: plan.cols, rows: plan.rows, height: plan.height, type: plan.type, tilt: 0 });
  return { ...lit, standard: plan.standard };
}

/** Классы нормы со своими цифрами — для плиток выбора. */
export const classChoices = (sport: string) => {
  const found = sportById(sport);
  if (!found) return [];
  return CLASSES.map((cls) => ({ cls, figures: sportClassFigures(found, cls), id: standardForClass(found.id, cls) }));
};
