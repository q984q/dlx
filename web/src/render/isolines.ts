export type Segment = [number, number, number, number];

/** Marching squares over row-major samples; coordinates are in sample units. */
export function isoSegments(values: ArrayLike<number>, nx: number, ny: number, level: number): Segment[] {
  const out: Segment[] = [];
  const at = (i: number, j: number) => values[j * nx + i];
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const hits: [number, number][] = [];
      for (let e = 0; e < 4; e++) {
        const a = v[e];
        const b = v[(e + 1) % 4];
        if (a < level !== b < level) {
          const t = (level - a) / (b - a);
          const p = corners[e];
          const q = corners[(e + 1) % 4];
          hits.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      for (let h = 0; h + 1 < hits.length; h += 2) out.push([...hits[h], ...hits[h + 1]]);
    }
  }
  return out;
}
