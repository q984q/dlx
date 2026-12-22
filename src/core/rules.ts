import type { Project } from './project';
import { standBands } from './stands';

/**
 * Правила расстановки опор, по которым считают все — от пособия FIFA до СП 440:
 *
 * 1. В полосе 5 м вокруг поля опоры ставить нельзя: игроки выбегают за линию и могут налететь.
 * 2. Угол от центра поля к нижнему прожектору должен быть не меньше 25° — иначе прожектор
 *    светит игроку в глаза и слепящее действие растёт. Отсюда минимальная высота: h = d·tg25°.
 * 3. Мачты ниже 15 м для игры не применяют: наклон лучей выходит за 70°, слепящее действие
 *    выходит из нормы.
 * 4. Опоры ставят за линиями ворот и бровками: сектор ворот и зона угловых должны быть свободны.
 */

/** Полоса вокруг поля, свободная от опор, м. */
export const MAST_BAND = 5;
/** Наименьший угол от центра поля к нижнему прожектору, градусы. */
export const VIEW_ANGLE = 25;
/** Наименьшая высота опоры для игрового поля, м. */
export const MIN_MAST_HEIGHT = 15;

const TAN25 = Math.tan((VIEW_ANGLE * Math.PI) / 180);

/** Нужная высота опоры: расстояние от центра поля до опоры, умноженное на tg 25°. */
export const minHeightAt = (distance: number): number => distance * TAN25;

export interface MastIssue {
  mastId: string;
  name: string;
  /** Что не так с опорой. */
  problems: string[];
  /** До какой высоты её надо поднять, чтобы угол до нижнего прожектора стал 25°. */
  needHeight: number;
}

/**
 * Проверка расстановки опор по правилам. Пустой список — всё в порядке.
 * Если у проекта есть трибуны, добавляются ещё два условия: опора не стоит в трибуне
 * и её прожекторы не спрятаны за кромкой трибуны.
 */
export function mastIssues(project: Project): MastIssue[] {
  const { pitch } = project;
  const out: MastIssue[] = [];
  for (const m of project.masts) {
    const dx = Math.max(Math.abs(m.x - pitch.cx) - pitch.l / 2, 0);
    const dy = Math.max(Math.abs(m.y - pitch.cy) - pitch.w / 2, 0);
    const outside = Math.max(dx, dy);
    const distance = Math.hypot(m.x - pitch.cx, m.y - pitch.cy);
    const needHeight = Math.round(minHeightAt(distance) * 10) / 10;
    const problems: string[] = [];
    if (outside < MAST_BAND) {
      const where = outside < 0.3 ? 'на самом поле' : `в ${Math.round(outside * 10) / 10} м от линии`;
      problems.push(`стоит ${where}, а ближе ${MAST_BAND} м от поля опоры ставить нельзя`);
    }
    if (m.h < MIN_MAST_HEIGHT) problems.push(`высота ${Math.round(m.h)} м — ниже ${MIN_MAST_HEIGHT} м для игры не применяют`);
    if (m.h + 0.5 < needHeight) problems.push(`до 25° от центра поля нужно ${Math.round(needHeight)} м`);
    const bands = standBands(project);
    if (bands.length) {
      const band = bands.find(
        (b) => m.x >= b.from[0] - 0.5 && m.x <= b.to[0] + 0.5 && m.y >= b.from[1] - 0.5 && m.y <= b.to[1] + 0.5,
      );
      const top = Math.max(...bands.map((b) => b.top));
      const outer = Math.max(...bands.map((b) => Math.max(Math.abs(b.from[0] - pitch.cx), Math.abs(b.from[1] - pitch.cy))));
      if (band) {
        problems.push('стоит в трибуне: опору ставят за последним рядом или на кромке крыши');
      } else if (m.h < top + 1 && Math.max(Math.abs(m.x - pitch.cx), Math.abs(m.y - pitch.cy)) >= outer) {
        problems.push(`прожекторы ниже кромки трибуны (${Math.round(top * 10) / 10} м): трибуна закроет часть поля`);
      }
    }
    if (problems.length) out.push({ mastId: m.id, name: m.name, problems, needHeight });
  }
  return out;
}

/** Расстояние от центра поля до опоры — из него считается нужная высота. */
export const centreDistance = (project: Project, x: number, y: number): number =>
  Math.hypot(x - project.pitch.cx, y - project.pitch.cy);
