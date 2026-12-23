/** Pitch coordinates: u along the long axis, v across it, origin at the centre spot. */
import type { Area, Project } from '../model';

export interface Frame {
  length: number;
  width: number;
  /** Ground height. */
  ground: number;
  /** Unit vectors of u and v in world plan coordinates. */
  eu: [number, number];
  ev: [number, number];
  local: (x: number, y: number) => [number, number];
  world: (u: number, v: number) => [number, number];
}

export const fieldOf = (project: Project): Area | undefined => project.field ?? project.grids[0];

export function pitchFrame(field: Area): Frame {
  const long = field.width >= field.height;
  const eu: [number, number] = long ? [field.ax[0], field.ax[1]] : [field.ay[0], field.ay[1]];
  const ev: [number, number] = long ? [field.ay[0], field.ay[1]] : [-field.ax[0], -field.ax[1]];
  const [cx, cy, ground] = field.center;
  return {
    length: Math.max(field.width, field.height),
    width: Math.min(field.width, field.height),
    ground,
    eu,
    ev,
    local: (x, y) => [(x - cx) * eu[0] + (y - cy) * eu[1], (x - cx) * ev[0] + (y - cy) * ev[1]],
    world: (u, v) => [cx + eu[0] * u + ev[0] * v, cy + eu[1] * u + ev[1] * v],
  };
}

/** A pitch of the given size centred on the origin, long side along X. */
export const plainField = (length: number, width: number): Area => ({
  name: 'Футбольное поле',
  center: [0, 0, 0],
  ax: [1, 0, 0],
  ay: [0, 1, 0],
  width: length,
  height: width,
});

/**
 * A point rounded to the grid of the pitch, not of the screen: 0,5 m along its axes, 0,1 m when the
 * step is fine. Masts snapped this way stand exactly on the lines of a rotated field, which a grid of
 * the world axes would miss by a few centimetres — and the drawing must be exact, not nearly right.
 */
export function snapToFrame(frame: Frame, x: number, y: number, fine = false): [number, number] {
  const step = fine ? 0.1 : 0.5;
  const [u, v] = frame.local(x, y);
  return frame.world(Math.round(u / step) * step, Math.round(v / step) * step);
}
