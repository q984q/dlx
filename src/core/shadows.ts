import { fenceOf, fenceSpans } from './fence';
import type { Project } from './project';
import type { Vec3 } from './vec';

/**
 * Тени от конструкций: трибуны и глухой забор закрывают часть поля от прожекторов.
 *
 * Считаются только те препятствия, которые есть в модели: трибуны вдоль бровок и ограда,
 * если она отмечена глухой. Сетка-рабица прозрачная и свет не держит. Козырьки и опоры
 * пока не задаются, поэтому в расчёт не входят; об этом сказано в отчёте.
 */

export interface Obstacle {
  min: Vec3;
  max: Vec3;
  label: string;
}

/** Толщина полотна забора: для расчёта тени тонкая стена. */
const FENCE_THICKNESS = 0.15;

/** Что мешает свету: короб трибуны на всю длину поля и стены глухого забора. */
export function obstaclesOf(project: Project): Obstacle[] {
  const out: Obstacle[] = [];
  const { pitch } = project;
  const stand = project.stands;
  if (stand && stand.rows >= 1) {
    const halfLength = pitch.l / 2 + 8;
    const inner = pitch.w / 2 + stand.gap;
    const outer = inner + stand.rows * stand.tread;
    const top = stand.rows * stand.rise;
    for (const side of [-1, 1]) {
      out.push({
        min: [pitch.cx - halfLength, pitch.cy + (side > 0 ? inner : -outer), 0] as Vec3,
        max: [pitch.cx + halfLength, pitch.cy + (side > 0 ? outer : -inner), top] as Vec3,
        label: 'трибуна',
      });
    }
  }
  // Глухой забор держит свет; сетка — нет.
  const cfg = fenceOf(project);
  if (cfg.enabled && cfg.opaque && cfg.height > 0) {
    const h = cfg.height;
    for (const span of fenceSpans(project)) {
      const [ax, ay] = span.from;
      const [bx, by] = span.to;
      const horizontal = Math.abs(ay - by) < 1e-6;
      const t = FENCE_THICKNESS / 2;
      out.push({
        min: [Math.min(ax, bx) - (horizontal ? 0 : t), Math.min(ay, by) - (horizontal ? t : 0), 0] as Vec3,
        max: [Math.max(ax, bx) + (horizontal ? 0 : t), Math.max(ay, by) + (horizontal ? t : 0), h] as Vec3,
        label: 'забор',
      });
    }
  }
  return out;
}

/** Пересекает ли отрезок коробку (метод плит). */
function hits(from: Vec3, to: Vec3, box: Obstacle): boolean {
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = to[i]! - from[i]!;
    if (Math.abs(d) < 1e-9) {
      if (from[i]! < box.min[i]! || from[i]! > box.max[i]!) return false;
      continue;
    }
    let a = (box.min[i]! - from[i]!) / d;
    let b = (box.max[i]! - from[i]!) / d;
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }
  return true;
}

/** Виден ли каждый узел сетки из точки `from`: 1 — да, 0 — закрыт конструкцией. */
export function visibleMask(from: Vec3, points: Float64Array, obstacles: Obstacle[]): Uint8Array {
  const n = points.length / 3;
  const mask = new Uint8Array(n);
  if (obstacles.length === 0) {
    mask.fill(1);
    return mask;
  }
  for (let i = 0; i < n; i++) {
    const to: Vec3 = [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!];
    mask[i] = obstacles.some((box) => hits(from, to, box)) ? 0 : 1;
  }
  return mask;
}
