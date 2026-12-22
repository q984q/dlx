export type Vec3 = readonly [number, number, number];

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 0 ? scale(a, 1 / l) : [0, 0, -1];
};

export const DEG = Math.PI / 180;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Оси прожектора: x и y лежат в плоскости стекла (x всегда горизонтальна), dir смотрит по лучу. */
export interface Frame {
  readonly x: Vec3;
  readonly y: Vec3;
  readonly dir: Vec3;
}

/**
 * Ориентация по точке прицеливания. Правило то же, что у DIALux: лира поворачивает прожектор
 * вокруг вертикали и наклоняет вокруг горизонтальной оси x. roll доворачивает корпус вокруг луча.
 */
export function frameFromAim(pos: Vec3, aim: Vec3, roll = 0): Frame {
  const dir = normalize(sub(aim, pos));
  const h = Math.hypot(dir[0], dir[1]);
  const x: Vec3 = h > 1e-9 ? [dir[1] / h, -dir[0] / h, 0] : [1, 0, 0];
  const y = cross(scale(dir, -1), x);
  if (!roll) return { x, y, dir };
  const c = Math.cos(roll * DEG);
  const s = Math.sin(roll * DEG);
  return {
    x: add(scale(x, c), scale(y, s)),
    y: add(scale(y, c), scale(x, -s)),
    dir,
  };
}
