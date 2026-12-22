import type { Luminaire } from './project';
import { DEG } from './vec';

export interface AimAngles {
  /** Угол луча от вертикали, градусы: 0 — строго вниз, 90 — в горизонт. */
  tilt: number;
  /** Направление на плане, градусы от оси x против часовой стрелки. */
  azimuth: number;
  /** Расстояние от мачты до точки прицеливания по земле, м. */
  distance: number;
}

/** Углы, по которым прожектор наводят на мачте. */
export function aimAngles(l: Luminaire): AimAngles {
  const dx = l.aim[0] - l.pos[0];
  const dy = l.aim[1] - l.pos[1];
  const distance = Math.hypot(dx, dy);
  const azimuth = Math.atan2(dy, dx) / DEG;
  return {
    tilt: Math.atan2(distance, l.pos[2] - l.aim[2]) / DEG,
    azimuth: azimuth < 0 ? azimuth + 360 : azimuth,
    distance,
  };
}

/** Больше 70° от вертикали — риск ослепить игроков: такой предел дают руководства FIFA и УЕФА. */
export const MAX_TILT = 70;
