import type { Photometry } from '../model';

const wrap = (a: number) => ((a % 360) + 360) % 360;
const key = (a: number) => Math.round(wrap(a) * 1000) / 1000;

/**
 * Builds a full 0–360° table from measured planes. `mirrors` maps a measured C angle to the
 * angles that share its values by symmetry.
 */
export function expandPlanes(planes: number[], values: number[][], mirrors: (c: number) => number[], g: number[]): Photometry {
  const table = new Map<number, number[]>();
  planes.forEach((c, k) => {
    for (const angle of [c, ...mirrors(c)]) if (!table.has(key(angle))) table.set(key(angle), values[k]);
  });
  const c = [...table.keys()].sort((a, b) => a - b);
  let rows = c.map((angle) => table.get(angle)!);
  let gamma = g;
  if (gamma[0] > 0) {
    // Uplight-only tables start above 0°; nothing is emitted below their first angle.
    gamma = [0, gamma[0] - 0.001, ...gamma];
    rows = rows.map((r) => [0, 0, ...r]);
  }
  if (c[0] !== 0) throw new Error('В таблице нет плоскости C0.');
  return { c, g: gamma, i: rows };
}

/** Total flux (lm) of a table given in candela. */
export function integrateFlux({ c, g, i }: Photometry): number {
  const RAD = Math.PI / 180;
  const n = c.length;
  let flux = 0;
  for (let k = 0; k < n; k++) {
    // Each plane covers half the angle to either neighbour.
    const span = n <= 2 ? 360 / n : wrap(c[(k + 1) % n] - c[(k + n - 1) % n]) / 2;
    const width = span * RAD;
    for (let j = 0; j + 1 < g.length; j++) {
      const solid = Math.cos(g[j] * RAD) - Math.cos(g[j + 1] * RAD);
      flux += width * solid * ((i[k][j] + i[k][j + 1]) / 2);
    }
  }
  return flux;
}
