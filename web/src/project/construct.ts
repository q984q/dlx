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
import type { DesignOption, DesignRequest } from '../design/design';
import { lampsByFlux, TYPICAL } from '../design/library';
import { mastSpots, placeMasts, type MastScheme } from '../design/mounting';
import { sportClassFigures, sportById, CLASSES, type SportClass } from '../calc/sports';
import { markingOfSport } from '../render/markings';
import { standardFor } from '../calc/standards';
import type { CustomNorm, LumType, Project, Room } from '../model';
import { addMast, newProject } from './edit';
import { placeLuminaires, roomProject } from './room';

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
  /** Свои люксы, когда человек задал их сам вместо класса EN 12193. */
  custom?: CustomNorm;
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
  const std = standardFor(plan.standard, plan.custom);
  if (!std) return plan.perMast;
  const total = lampsByFlux(std, plan.length * plan.width, plan.type, 0.8);
  return Math.max(1, Math.min(16, Math.ceil(total / Math.max(1, plan.masts))));
}

/** Что просит норма: люксы и равномерность выбранного класса. */
export function normFigures(plan: PitchPlan) {
  const std = standardFor(plan.standard, plan.custom);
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

/**
 * Ряды светильников и подвес под норму помещения: N = E·A / (Ф·КЭ·U), раскладка — по сторонам.
 *
 * Раньше ряды считались «по шагу от высоты», и офис 12 × 8 на 500 лк получал 8 светильников по
 * 3600 лм — около 120 лк, вчетверо меньше нормы. Здесь число берётся из потока, который просит норма.
 */
export function roomFit(room: Room, standard: string, type: LumType): { cols: number; rows: number; height: number; total: number } {
  const need = standardFor(standard)?.eh.avg ?? 300;
  const area = Math.max(1, room.length * room.width);
  // 0,8 — КЭ, 0,5 — доля потока на рабочей плоскости: та же грубая оценка, что в подсказках окна.
  const total = Math.max(1, Math.ceil((need * area) / Math.max(1, type.flux * 0.8 * 0.5)));
  const ratio = room.length / Math.max(0.1, room.width);
  const cols = Math.max(1, Math.min(60, Math.round(Math.sqrt(total * ratio))));
  const rows = Math.max(1, Math.min(40, Math.ceil(total / cols)));
  return { cols, rows, height: Math.max(0.5, room.height - 0.1), total: cols * rows };
}

/** План помещения по умолчанию: светильник по высоте комнаты и ряды под норму. */
export function defaultRoom(room: Room, standard: string, types: LumType[] = []): RoomPlan {
  const pool = roomTypes(types.length ? types : TYPICAL);
  // Офисный 36 Вт для низкой комнаты, зальный — для высокого зала: подвес решает, что туда влезет.
  const type = pool.find((t) => t.id === (room.height > 6 ? 'indoor-150' : 'indoor-36')) ?? pool[0];
  const fit = roomFit(room, standard, type);
  return { room, standard, cols: fit.cols, rows: fit.rows, height: fit.height, type };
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

/**
 * Заготовка площадки: размеры, разметка, покрытие, норма и забор — но без мачт и прожекторов.
 * На неё подбор освещения ставит свои опоры, поэтому мачты конструктора сюда не входят.
 */
export function pitchBase(plan: PitchPlan, name?: string): Project {
  const sport = sportById(plan.sport);
  const base = newProject(plan.length, plan.width, [plan.type]);
  const fence = plan.fence > 0 ? { height: plan.fence, distance: Math.max(1, Math.round(plan.runoff * 10) / 10) } : undefined;
  return {
    ...base,
    name: name ?? (sport ? sport.name.split(',')[0] : 'Новая площадка'),
    sport: plan.sport,
    marking: markingOfSport(plan.sport),
    surface: plan.surface,
    standard: plan.standard,
    custom: plan.custom,
    ...(fence ? { fence } : {}),
  };
}

/** Мачты конструктора так, как их ждёт подбор освещения: в координатах поля. */
export const mastsRequest = (plan: PitchPlan) => mastPoints(plan).map((m) => ({ u: m.x, v: m.y, h: m.z }));

/**
 * Запрос подбора для тех мачт, что выбрал человек: подбор ищет только прицелы и число прожекторов,
 * расстановку не меняет. Один тип — тот, что выбран в конструкторе.
 */
export function pitchRequest(base: Project, plan: PitchPlan, types: LumType[] = [plan.type]): DesignRequest {
  return {
    base,
    standard: plan.standard,
    custom: plan.custom,
    scheme: 'custom',
    masts: mastsRequest(plan),
    types: types.length ? types : [plan.type],
    maxTilt: 65,
    reflectance: 0.2,
  };
}

/** Проект из готового варианта подбора: его прожекторы, его норма, забор конструктора остаётся. */
export function projectFromOption(base: Project, option: DesignOption, plan: PitchPlan): Project {
  const types = base.types.some((t) => t.id === option.type.id) ? base.types : [...base.types, option.type];
  return {
    ...base,
    types,
    lums: option.lums,
    standard: plan.standard,
    custom: plan.custom,
    // Норма не выполнена — это сказано в проекте, а не спрятано: панель покажет предупреждение.
    warnings: option.ok
      ? []
      : [
          `Конструктор: с этим прожектором норма ${standardFor(plan.standard, plan.custom)?.name ?? plan.standard} не выполняется. ` +
            'Подберите прожектор сильнее или добавьте мачты — кнопка «Подобрать освещение» сделает это за вас.',
        ],
  };
}

/** Лучший вариант подбора: сначала тот, что и норму выполняет, и светит ровно. */
export const bestOption = (options: DesignOption[]): DesignOption | undefined =>
  options.find((o) => o.ok && o.even) ?? options.find((o) => o.ok) ?? options[0];

/** Проект площадки из ответов конструктора: размеры, норма, мачты с прожекторами, забор. */
export function buildPitch(plan: PitchPlan): Project {
  let project = pitchBase(plan);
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
