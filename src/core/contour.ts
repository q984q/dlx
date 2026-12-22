/** Замкнутый контур: координаты узлов сетки попарно, border[i] — отрезок i→i+1 идёт по краю области. */
export interface Loop {
  points: Float32Array;
  border: Uint8Array;
}

/**
 * Области, где значение не ниже level, методом марширующих квадратов. Поле окружается
 * «нулевой» рамкой той же геометрии, поэтому контуры всегда замкнуты и годятся для заливки.
 */
export function contour(field: ArrayLike<number>, nx: number, ny: number, level: number): Loop[] {
  const W = nx + 2;
  const H = ny + 2;
  const inside = (i: number, j: number) => i > 0 && j > 0 && i <= nx && j <= ny;
  const at = (i: number, j: number) => (inside(i, j) ? field[(j - 1) * nx + i - 1]! : -1e9);
  const X = (i: number) => Math.min(nx - 1, Math.max(0, i - 1));
  const Y = (j: number) => Math.min(ny - 1, Math.max(0, j - 1));

  // Ребро сетки задаётся начальным узлом и направлением; через него проходит не больше одной точки контура.
  const edgeH = (i: number, j: number) => 2 * (j * W + i);
  const edgeV = (i: number, j: number) => 2 * (j * W + i) + 1;
  const next = new Int32Array(2 * W * H).fill(-1);
  const px = new Float32Array(2 * W * H);
  const py = new Float32Array(2 * W * H);
  const rim = new Uint8Array(2 * W * H);
  const starts: number[] = [];

  const cross = (edge: number, i: number, j: number, k: number, l: number) => {
    const a = at(i, j);
    const b = at(k, l);
    const outer = !inside(i, j) || !inside(k, l);
    const t = outer ? (inside(i, j) ? 0 : 1) : (level - a) / (b - a);
    px[edge] = X(i) + (X(k) - X(i)) * t;
    py[edge] = Y(j) + (Y(l) - Y(j)) * t;
    rim[edge] = outer ? 1 : 0;
  };

  for (let j = 0; j < H - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      const code = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (c >= level ? 4 : 0) | (d >= level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const bottom = edgeH(i, j);
      const right = edgeV(i + 1, j);
      const top = edgeH(i, j + 1);
      const left = edgeV(i, j);
      if ((code & 1) !== ((code >> 1) & 1)) cross(bottom, i, j, i + 1, j);
      if (((code >> 1) & 1) !== ((code >> 2) & 1)) cross(right, i + 1, j, i + 1, j + 1);
      if (((code >> 2) & 1) !== ((code >> 3) & 1)) cross(top, i, j + 1, i + 1, j + 1);
      if ((code & 1) !== ((code >> 3) & 1)) cross(left, i, j, i, j + 1);
      // Большие значения всегда слева по ходу контура.
      const link = (from: number, to: number) => {
        next[from] = to;
        starts.push(from);
      };
      switch (code) {
        case 1: link(bottom, left); break;
        case 2: link(right, bottom); break;
        case 3: link(right, left); break;
        case 4: link(top, right); break;
        case 6: link(top, bottom); break;
        case 7: link(top, left); break;
        case 8: link(left, top); break;
        case 9: link(bottom, top); break;
        case 11: link(right, top); break;
        case 12: link(left, right); break;
        case 13: link(bottom, right); break;
        case 14: link(left, bottom); break;
        default: {
          const high = (a + b + c + d) / 4 >= level;
          if (code === 5) {
            if (high) { link(bottom, right); link(top, left); }
            else { link(bottom, left); link(top, right); }
          } else if (high) { link(left, bottom); link(right, top); }
          else { link(right, bottom); link(left, top); }
        }
      }
    }
  }

  const loops: Loop[] = [];
  for (const s of starts) {
    if (next[s] === -1) continue;
    const xs: number[] = [];
    const border: number[] = [];
    for (let e = s; next[e] !== -1; ) {
      const n = next[e]!;
      next[e] = -1;
      xs.push(px[e]!, py[e]!);
      border.push(rim[e]! & rim[n]!);
      e = n;
    }
    if (xs.length >= 6) loops.push({ points: Float32Array.from(xs), border: Uint8Array.from(border) });
  }
  return loops;
}

/** Круглые уровни освещённости: шаг 1, 2, 2,5 или 5 на степень десяти, не больше target полос. */
export function niceLevels(max: number, target = 9): number[] {
  if (!(max > 0)) return [];
  const raw = max / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * power).find((s) => s >= raw * 0.999)!;
  const out: number[] = [];
  for (let k = 1; k * step < max; k++) out.push(Math.round(k * step * 1000) / 1000);
  return out;
}
