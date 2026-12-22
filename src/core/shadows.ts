import type { Project } from './project';
import type { Vec3 } from './vec';

/**
 * Тени от конструкций: трибуны закрывают часть поля от прожекторов.
 *
 * Считаются только те препятствия, которые есть в модели, — трибуны вдоль бровок.
 * Ограда не мешает: сетка прозрачная. Козырьки и опоры пока не задаются, поэтому в расчёт
 * не входят; об этом сказано в отчёте.
 */

export interface Obstacle {
  min: Vec3;
  max: Vec3;
  label: string;
}

/** Что мешает свету: короб трибуны на всю длину поля. */
export function obstaclesOf(project: Project): Obstacle[] {
  const stand = project.stands;
  if (!stand || stand.rows < 1) return [];
  const { pitch } = project;
  const halfLength = pitch.l / 2 + 8;
  const inner = pitch.w / 2 + stand.gap;
  const outer = inner + stand.rows * stand.tread;
  const top = stand.rows * stand.rise;
  return [-1, 1].map((side) => ({
    min: [pitch.cx - halfLength, pitch.cy + (side > 0 ? inner : -outer), 0] as Vec3,
    max: [pitch.cx + halfLength, pitch.cy + (side > 0 ? outer : -inner), top] as Vec3,
    label: 'трибуна',
  }));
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
