import { describe, expect, it } from 'vitest';
import { beamAngle, peakIntensity } from '../src/calc/beam';
import { coord, fmt, formatLux, plural, short } from '../src/render/colormap';

describe('figures as the interface and the report show them', () => {
  it('uses the decimal comma', () => {
    expect([fmt(0.6349, 2), formatLux(80.34), formatLux(2721.6), short(11.9004), short(40.00001), coord(-0.02)]).toEqual([
      '0,63', '80,3', '2722', '11,9', '40', '0,0',
    ]);
  });

  it('declines the noun with the number', () => {
    const masts = (n: number) => plural(n, 'мачта', 'мачты', 'мачт');
    expect([1, 2, 4, 5, 11, 12, 21, 24, 111, 160].map(masts)).toEqual([
      'мачта', 'мачты', 'мачты', 'мачт', 'мачт', 'мачт', 'мачта', 'мачты', 'мачт', 'мачт',
    ]);
  });

  it('measures the beam angle at half the peak intensity', () => {
    const g = Array.from({ length: 91 }, (_, k) => k);
    const photometry = { c: [0], g, i: [g.map((a) => 1000 * Math.cos((a * Math.PI) / 180) ** 30)] };
    expect(peakIntensity(photometry)).toBe(1000);
    // cos^30 falls to one half at 12.3 degrees from the axis.
    expect(beamAngle(photometry, 0)).toBeCloseTo(24, 0);
    expect(beamAngle(photometry, 90)).toBe(beamAngle(photometry, 0));
  });
});
