/**
 * Куда светит прожектор: точка прицеливания переводится в понятное место поля.
 * Нужно, чтобы в таблице наведения было видно, кто освещает угол, а кто — центр.
 */

export type PitchRect = { cx: number; cy: number; l: number; w: number };

const band = (v: number) => (v < -0.25 ? -1 : v > 0.25 ? 1 : 0);

const NAMES: Record<string, string> = {
  '-1,-1': 'левый нижний угол',
  '-1,0': 'левый край',
  '-1,1': 'левый верхний угол',
  '0,-1': 'низ, центр',
  '0,0': 'центр поля',
  '0,1': 'верх, центр',
  '1,-1': 'правый нижний угол',
  '1,0': 'правый край',
  '1,1': 'правый верхний угол',
};

/** Зона поля для точки (x, y) в координатах проекта. */
export function zoneOf(pitch: PitchRect, x: number, y: number): string {
  const dx = (x - pitch.cx) / Math.max(pitch.l / 2, 0.01);
  const dy = (y - pitch.cy) / Math.max(pitch.w / 2, 0.01);
  if (Math.abs(dx) > 1.02 || Math.abs(dy) > 1.02) return 'мимо поля';
  return NAMES[`${band(dx)},${band(dy)}`] ?? 'центр поля';
}
