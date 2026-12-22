/** Figures that describe a light distribution, for the data sheet and the 3D beams. */
import type { Photometry } from '../model';
import { intensity } from './illuminance';

/** Highest intensity in the table, cd/klm. */
export const peakIntensity = ({ i }: Photometry) => i.reduce((max, plane) => plane.reduce((m, v) => Math.max(m, v), max), 0);

/** Full width of the beam at half the peak intensity in the plane through C = `c` and C + 180°, degrees. */
export function beamAngle(photometry: Photometry, c: number): number {
  const half = peakIntensity(photometry) / 2;
  const edge = (plane: number) => {
    for (let g = 90; g >= 0; g -= 0.5) if (intensity(photometry, plane, g) >= half) return g;
    return 0;
  };
  return edge(c) + edge(c + 180);
}

/** Luminous flux ratio per watt, lm/W. */
export const efficacy = (type: { flux: number; power: number }) => (type.power ? type.flux / type.power : 0);
