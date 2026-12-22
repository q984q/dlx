import type { Project } from './project.ts';

/**
 * Ограда по периметру участка. По умолчанию — сетка-рабица 2,4 м в трёх метрах от бровки:
 * так она и рисовалась раньше. Высота, отступ и стороны задаются в свойствах проекта.
 *
 * Сетка свет не держит и в расчёт не входит. Глухой забор (профлист, бетон) держит:
 * если он отмечен глухим, его стены становятся препятствиями для света и дают тень.
 */

export type FenceSide = 'near' | 'far' | 'left' | 'right';

export interface Fence {
  /** Есть ли ограда вообще. */
  enabled: boolean;
  /** Высота полотна, м. */
  height: number;
  /** Отступ от бровки поля, м. */
  offset: number;
  /** С каких сторон стоит. */
  sides: Record<FenceSide, boolean>;
  /** Глухой забор: держит свет и считается тенью. */
  opaque: boolean;
}

export const FENCE_DEFAULT: Fence = {
  enabled: true,
  height: 2.4,
  offset: 3,
  sides: { near: true, far: true, left: true, right: true },
  opaque: false,
};

export const FENCE_SIDES: { id: FenceSide; name: string }[] = [
  { id: 'near', name: 'Ближняя' },
  { id: 'far', name: 'Дальняя' },
  { id: 'left', name: 'Левая' },
  { id: 'right', name: 'Правая' },
];

/** Ограда проекта с подстановкой умолчаний: старые файлы её не содержат. */
export function fenceOf(project: { fence?: Fence | null }): Fence {
  const f = project.fence;
  if (!f) return { ...FENCE_DEFAULT, sides: { ...FENCE_DEFAULT.sides } };
  return {
    ...FENCE_DEFAULT,
    ...f,
    sides: { ...FENCE_DEFAULT.sides, ...f.sides },
    height: f.height > 0 ? f.height : FENCE_DEFAULT.height,
  };
}

/** Отрезок ограды на плане: от угла до угла, в мировых координатах. */
export interface FenceSpan {
  side: FenceSide;
  from: [number, number];
  to: [number, number];
}

/** Отрезки включённых сторон. По ним рисуется 3D и строятся препятствия для расчёта. */
export function fenceSpans(project: Project): FenceSpan[] {
  const cfg = fenceOf(project);
  if (!cfg.enabled) return [];
  const { pitch } = project;
  const halfL = pitch.l / 2 + cfg.offset;
  const halfW = pitch.w / 2 + cfg.offset;
  const x0 = pitch.cx - halfL;
  const x1 = pitch.cx + halfL;
  const y0 = pitch.cy - halfW;
  const y1 = pitch.cy + halfW;
  const out: FenceSpan[] = [];
  if (cfg.sides.near) out.push({ side: 'near', from: [x0, y0], to: [x1, y0] });
  if (cfg.sides.far) out.push({ side: 'far', from: [x0, y1], to: [x1, y1] });
  if (cfg.sides.left) out.push({ side: 'left', from: [x0, y0], to: [x0, y1] });
  if (cfg.sides.right) out.push({ side: 'right', from: [x1, y0], to: [x1, y1] });
  return out;
}

/** Сколько сторон включено. */
export const fenceSideCount = (cfg: Fence): number => FENCE_SIDES.filter((s) => cfg.sides[s.id]).length;
