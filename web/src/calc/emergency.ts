/**
 * Аварийное освещение по EN 1838: путь эвакуации и антипаническая зона.
 *
 * Считается только прямой свет тех светильников, у которых есть аварийный поток: доля их обычного
 * потока, заданная в панели (0 — светильник в аварии не горит). Свет, отражённый от стен и потолка,
 * не учитывается — это занижает результат, а не завышает, и так и написано в подсказке.
 *
 * Путь эвакуации — ось объекта: для площадки это её длинная ось через центр, для помещения — тоже
 * длинная ось. Нормы EN 1838: на полу пути не меньше 1 лк, отношение максимума к минимуму вдоль
 * пути не больше 40, в антипанической зоне (вся площадь) — не меньше 0,5 лк.
 */
import type { Area, Luminaire, Project, Vec3 } from '../model';
import { fieldOf } from '../project/frame';
import { createEvaluator, stats, type Stats } from './illuminance';

/** Норма на полу пути эвакуации, лк. */
export const ROUTE_LUX = 1;
/** Норма в антипанической зоне, лк. */
export const PANIC_LUX = 0.5;
/** Наибольшее отношение максимума к минимуму вдоль пути. */
export const ROUTE_RATIO = 40;
/** Шаг точек вдоль пути, м. */
const STEP = 0.5;
/** Разрешение растра антипанической зоны. */
const PANIC_GRID: [number, number] = [19, 13];

export interface RouteResult {
  /** Длина пути, м. */
  length: number;
  /** Сколько точек проверено. */
  points: number;
  min: number;
  max: number;
  /** max/min — ровность пути по EN 1838 не хуже 40. */
  ratio: number;
}

export interface EmergencySurvey {
  /** Общая доля аварийного потока, 0…1. */
  share: number;
  /** Сколько светильников горит в аварии. */
  lamps: number;
  /** Установленный аварийный поток, лм. */
  flux: number;
  route: RouteResult;
  area: Stats;
  routeOk: boolean;
  areaOk: boolean;
  ratioOk: boolean;
  /** Всё вместе: путь, антипаника и ровность. */
  ok: boolean;
}

/** Доля потока, которую светильник отдаёт в аварии. */
export const emergencyOf = (project: Project, lum: Luminaire): number => {
  const share = lum.emergency ?? project.emergencyShare ?? 0;
  return Math.min(1, Math.max(0, share));
};

/** Светильники с аварийным потоком, у которых поток уже умножен на его долю. */
export function emergencyLamps(project: Project): Luminaire[] {
  return project.lums
    .map((l) => ({ lum: l, share: emergencyOf(project, l) }))
    .filter(({ share }) => share > 0.001)
    .map(({ lum, share }) => ({ ...lum, flux: lum.flux * share }));
}

/** Точки пути эвакуации: ось объекта с шагом полметра. */
export function routePoints(area: Area, ground: number): Float64Array {
  const count = Math.max(3, Math.round(area.width / STEP) + 1);
  const out = new Float64Array(count * 3);
  for (let k = 0; k < count; k++) {
    const s = -area.width / 2 + (k * area.width) / (count - 1);
    out[k * 3] = area.center[0] + area.ax[0] * s;
    out[k * 3 + 1] = area.center[1] + area.ax[1] * s;
    out[k * 3 + 2] = ground;
  }
  return out;
}

/** Точки антипанической зоны — по всей площади объекта. */
function panicPoints(area: Area, ground: number): Float64Array {
  const [nx, ny] = PANIC_GRID;
  const out = new Float64Array(nx * ny * 3);
  let k = 0;
  for (let j = 0; j < ny; j++) {
    const v = -area.height / 2 + ((j + 0.5) * area.height) / ny;
    for (let i = 0; i < nx; i++) {
      const u = -area.width / 2 + ((i + 0.5) * area.width) / nx;
      out[k++] = area.center[0] + area.ax[0] * u + area.ay[0] * v;
      out[k++] = area.center[1] + area.ax[1] * u + area.ay[1] * v;
      out[k++] = ground;
    }
  }
  return out;
}

/**
 * Аварийное освещение проекта. `share` подменяет проектную долю — так панель показывает, что будет
 * при другом аварийном потоке, ещё до того, как значение записано в проект.
 */
export function emergencySurvey(project: Project, share = project.emergencyShare ?? 0): EmergencySurvey | null {
  const field = fieldOf(project);
  if (!field || !project.lums.length) return null;
  const lamps = emergencyLamps({ ...project, emergencyShare: share });
  if (!lamps.length) return null;
  const ground = project.room ? 0 : field.center[2];
  const up: Vec3 = [0, 0, 1];
  const route = routePoints(field, ground);
  const routeValues = createEvaluator(route, up)(lamps, project.types, project.maintenance);
  const routeStats = stats(routeValues);
  const panicValues = createEvaluator(panicPoints(field, ground), up)(lamps, project.types, project.maintenance);
  const area = stats(panicValues);
  const ratio = routeStats.min > 0 ? routeStats.max / routeStats.min : Infinity;
  const result = {
    share,
    lamps: lamps.length,
    flux: lamps.reduce((s, l) => s + l.flux, 0),
    route: {
      length: field.width,
      points: routeValues.length,
      min: routeStats.min,
      max: routeStats.max,
      ratio,
    },
    area,
    routeOk: Math.round(routeStats.min * 10) / 10 >= ROUTE_LUX,
    areaOk: Math.round(area.min * 10) / 10 >= PANIC_LUX,
    ratioOk: ratio <= ROUTE_RATIO,
  };
  return { ...result, ok: result.routeOk && result.areaOk && result.ratioOk };
}

/** Слова для панели и отчёта: что не выполняется. */
export function emergencyVerdict(survey: EmergencySurvey): string {
  if (survey.ok) return 'Аварийное освещение выполняется';
  const bad: string[] = [];
  if (!survey.routeOk) bad.push('путь эвакуации темнее 1 лк');
  if (!survey.areaOk) bad.push('антипаника темнее 0,5 лк');
  if (!survey.ratioOk) bad.push('путь не ровнее 40:1');
  return `Не выполняется: ${bad.join(', ')}`;
}
