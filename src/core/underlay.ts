import type { Project } from './project.ts';

/**
 * Подложка плана: растровый чертёж участка (снимок генплана, скан PDF, экспорт DXF в картинку),
 * положенный под моделью. По ней удобно ставить мачты и поле по факту.
 *
 * Картинка живёт в метрах: `mPerPx` — сколько метров в одном пикселе, `cx`/`cy` — где на плане
 * её центр, `rotation` — поворот против часовой стрелки. Масштаб уточняется калибровкой:
 * щёлкаем две точки, расстояние между которыми известно, и говорим, сколько там метров.
 */
export interface Underlay {
  /** Картинка в data URL: проект остаётся одним файлом. */
  image: string;
  /** Размер картинки в пикселях. */
  width: number;
  height: number;
  /** Метров на пиксель. */
  mPerPx: number;
  /** Центр картинки на плане, м. */
  cx: number;
  cy: number;
  /** Поворот против часовой стрелки, градусы. */
  rotation: number;
  /** Непрозрачность, 0…1. */
  opacity: number;
  visible: boolean;
}

/** Размер картинки на плане, м. */
export const underlaySize = (u: Underlay): { w: number; h: number } => ({ w: u.width * u.mPerPx, h: u.height * u.mPerPx });

/** Ширина картинки на плане, м. */
export const underlayWidth = (u: Underlay): number => u.width * u.mPerPx;

/** Четыре угла подложки на плане: левый нижний, правый нижний, правый верхний, левый верхний. */
export function underlayCorners(u: Underlay): [number, number][] {
  const { w, h } = underlaySize(u);
  const a = (u.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const local: [number, number][] = [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ];
  return local.map(([x, y]) => [u.cx + x * cos - y * sin, u.cy + x * sin + y * cos] as [number, number]);
}

/** Габарит подложки: по нему план показывает всё целиком. */
export function underlayBounds(u: Underlay): { x0: number; y0: number; x1: number; y1: number } {
  const corners = underlayCorners(u);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * Координаты по чертежу: метры от левого нижнего угла подложки вдоль её сторон — так, как их
 * читают на генплане. Переводятся в координаты модели и обратно, поэтому мачту можно поставить
 * числом с чертежа, а не подбирать мышью.
 */
export interface DrawingPoint {
  x: number;
  y: number;
}

/** Мировая точка → координаты на чертеже. */
export function toDrawing(u: Underlay, x: number, y: number): DrawingPoint {
  const a = (-u.rotation * Math.PI) / 180;
  const dx = x - u.cx;
  const dy = y - u.cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  const { w, h } = underlaySize(u);
  return { x: lx + w / 2, y: ly + h / 2 };
}

/** Координаты на чертеже → мировая точка. */
export function fromDrawing(u: Underlay, px: number, py: number): { x: number; y: number } {
  const a = (u.rotation * Math.PI) / 180;
  const { w, h } = underlaySize(u);
  const lx = px - w / 2;
  const ly = py - h / 2;
  return { x: u.cx + lx * Math.cos(a) - ly * Math.sin(a), y: u.cy + lx * Math.sin(a) + ly * Math.cos(a) };
}

/** Левый нижний угол чертежа на плане: от него и считаются координаты по чертежу. */
export const underlayOrigin = (u: Underlay): [number, number] => underlayCorners(u)[0]!;

/**
 * Подложка, положенная по умолчанию: по центру поля, вписана в освещаемую территорию,
 * чтобы её сразу было видно целиком.
 */
export function fitUnderlay(project: Project, image: { data: string; width: number; height: number }): Underlay {
  const { ground, pitch } = project;
  // По ширине участка: план обычно шире поля, а высота добирается пропорцией.
  const mPerPx = ground.l / image.width;
  return {
    image: image.data,
    width: image.width,
    height: image.height,
    mPerPx,
    cx: pitch.cx,
    cy: pitch.cy,
    rotation: 0,
    opacity: 0.45,
    visible: true,
  };
}

/**
 * Новый масштаб по калибровке: две точки на плане и известное расстояние между ними, м.
 * Точки заданы в мировых координатах — их как раз и дают два щелчка по плану.
 */
export function calibratedScale(u: Underlay, a: [number, number], b: [number, number], real: number): number {
  const measured = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(measured > 1e-6) || !(real > 0)) return u.mPerPx;
  return (u.mPerPx * real) / measured;
}

/** Масштаб меняется вокруг опорной точки: она остаётся на месте, остальное тянется за ней. */
export function scaleAbout(u: Underlay, anchor: [number, number], nextPerPx: number): Underlay {
  const k = nextPerPx / u.mPerPx;
  return { ...u, mPerPx: nextPerPx, cx: anchor[0] + (u.cx - anchor[0]) * k, cy: anchor[1] + (u.cy - anchor[1]) * k };
}

/** Сколько метров между двумя точками плана сейчас. */
export const underlayDistance = (a: [number, number], b: [number, number]): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Попадает ли точка плана в подложку (с учётом поворота). */
export function underlayHolds(u: Underlay, x: number, y: number): boolean {
  const a = (-u.rotation * Math.PI) / 180;
  const dx = x - u.cx;
  const dy = y - u.cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  const { w, h } = underlaySize(u);
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}
