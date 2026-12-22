/**
 * Энергия: сколько стоит свет в год. Считается то, что видно в проекте — установленная мощность,
 * удельная мощность на площадь и на 100 лк, часы горения, киловатт-часы и LENI для помещений.
 *
 * LENI (EN 15193-1) в полном виде зависит от датчиков, дневного света и занятости помещения:
 * LENI = (W·t·F_C·F_O·F_D)/(A·1000). Здесь F_C = F_O = F_D = 1 — то есть свет горит все заявленные
 * часы на полную мощность, без датчиков и без экономии на дневном свете. Это верхняя граница: с
 * датчиками движения и постоянной освещённости LENI выйдет меньше, но на сколько — решает проект
 * автоматизации, а не расчёт освещённости.
 */
import type { Project } from '../model';
import { fieldOf } from '../project/frame';

export interface Energy {
  /** Установленная мощность, Вт. */
  power: number;
  /** Площадь: пол помещения, площадка или основание оболочки, м². */
  area: number;
  /** Удельная мощность, Вт/м². */
  density: number;
  /** Удельная мощность на 100 лк освещённости, Вт/(м²·100 лк); null без расчёта. */
  perLux: number | null;
  /** Часов горения в году. */
  hours: number;
  /** Расход за год, кВт·ч. */
  kwh: number;
  /** Цена киловатт-часа. */
  tariff: number;
  /** Счёт за год: киловатт-часы по тарифу. */
  cost: number;
  /** LENI, кВт·ч/(м²·год); только для помещений — у площадки нет нормируемой площади. */
  leni: number | null;
}

/** Привычные часы горения: помещение — рабочая смена в течение года, площадка — вечерние тренировки. */
export const usualHours = (project: Project) => project.room ? 2_500 : 1_200;

/** Цена киловатт-часа по умолчанию, тенге: столько стоит электроэнергия для юрлиц в Казахстане. */
export const USUAL_TARIFF = 25;

export function projectArea(project: Project): number {
  if (project.room) return project.room.length * project.room.width;
  const field = fieldOf(project);
  if (field) return field.width * field.height;
  const shell = project.shell;
  return shell ? shell.length * shell.width : 0;
}

export function energyOf(
  project: Project,
  avgLux: number | null = null,
  hours = project.hoursPerYear ?? usualHours(project),
  tariff = project.tariff ?? USUAL_TARIFF,
): Energy {
  const power = project.lums.reduce((s, l) => s + l.power, 0);
  const area = projectArea(project);
  const density = area > 0 ? power / area : 0;
  const kwh = (power / 1000) * hours;
  return {
    power,
    area,
    density,
    perLux: avgLux && avgLux > 0 && density > 0 ? (density * 100) / avgLux : null,
    hours,
    kwh,
    tariff,
    cost: kwh * tariff,
    leni: project.room && area > 0 ? kwh / area : null,
  };
}

/** Киловатт-часы с разделителем разрядов: «9 720». */
export const kwhText = (v: number) =>
  Math.round(v)
    .toLocaleString('ru-RU')
    .replace(/[\u00a0\u202f]/g, ' ');
