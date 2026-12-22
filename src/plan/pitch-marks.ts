/** Разметка поля в метрах: начало в центре, ось x вдоль длинной стороны. */
export interface PitchMarks {
  /** Замкнутые и разомкнутые линии. */
  lines: [number, number][][];
  arcs: { x: number; y: number; r: number; from: number; to: number }[];
  spots: [number, number][];
  goal: { width: number; depth: number; height: number };
  /** Число полос стрижки. */
  stripes: number;
}

/**
 * Разметка площадки без футбольных линий: граница, средняя линия и точка центра.
 * Для баскетбола, волейбола, гандбола и тенниса подробная разметка вида — следующий шаг;
 * здесь важно не рисовать чужому виду штрафную и ворота.
 */
function courtMarks(length: number, width: number): PitchMarks {
  const L = length / 2;
  const W = width / 2;
  return {
    lines: [
      [
        [-L, -W],
        [L, -W],
        [L, W],
        [-L, W],
        [-L, -W],
      ],
      [
        [0, -W],
        [0, W],
      ],
    ],
    arcs: [],
    spots: [[0, 0]],
    goal: { width: 0, depth: 0, height: 0 },
    stripes: 0,
  };
}

/** Разметка поля или площадки: штрихи стрижки и ворота — только у футбола и футзала. */
export function pitchMarks(length: number, width: number, football = true): PitchMarks {
  if (!football) return courtMarks(length, width);
  const L = length / 2;
  const W = width / 2;
  const lines: [number, number][][] = [
    [[-L, -W], [L, -W], [L, W], [-L, W], [-L, -W]],
    [[0, -W], [0, W]],
  ];
  const arcs: PitchMarks['arcs'] = [];
  const spots: [number, number][] = [[0, 0]];
  const box = (depth: number, half: number) => {
    for (const s of [-1, 1]) lines.push([[s * L, -half], [s * (L - depth), -half], [s * (L - depth), half], [s * L, half]]);
  };
  const corner = (r: number) => {
    arcs.push(
      { x: -L, y: -W, r, from: 0, to: 90 },
      { x: L, y: -W, r, from: 90, to: 180 },
      { x: L, y: W, r, from: 180, to: 270 },
      { x: -L, y: W, r, from: 270, to: 360 },
    );
  };

  if (length >= 75) {
    box(16.5, Math.min(W - 1.5, 20.16));
    box(5.5, Math.min(W - 3, 9.16));
    arcs.push({ x: 0, y: 0, r: 9.15, from: 0, to: 360 });
    const a = (Math.acos(5.5 / 9.15) * 180) / Math.PI;
    arcs.push({ x: L - 11, y: 0, r: 9.15, from: 180 - a, to: 180 + a }, { x: -L + 11, y: 0, r: 9.15, from: -a, to: a });
    spots.push([L - 11, 0], [-L + 11, 0]);
    corner(1);
    return { lines, arcs, spots, goal: { width: 7.32, depth: 2, height: 2.44 }, stripes: Math.round(length / 5.8) };
  }
  if (length >= 50) {
    box(10, Math.min(W - 3, 12));
    arcs.push({ x: 0, y: 0, r: 6, from: 0, to: 360 });
    spots.push([L - 8, 0], [-L + 8, 0]);
    corner(0.8);
    return { lines, arcs, spots, goal: { width: 5, depth: 1.6, height: 2 }, stripes: Math.round(length / 5) };
  }
  // Мини-футбол: штрафная из четвертей окружности от стоек ворот.
  const r = Math.min(6, L * 0.35);
  for (const s of [-1, 1]) {
    lines.push([[s * (L - r), -1.5], [s * (L - r), 1.5]]);
    const base = s === 1 ? 180 : 0;
    arcs.push(
      { x: s * L, y: 1.5, r, from: s === 1 ? 90 : 0, to: s === 1 ? base : 90 },
      { x: s * L, y: -1.5, r, from: s === 1 ? base : 270, to: s === 1 ? 270 : 360 },
    );
    spots.push([s * (L - r), 0]);
  }
  arcs.push({ x: 0, y: 0, r: 3, from: 0, to: 360 });
  corner(0.25);
  return { lines, arcs, spots, goal: { width: 3, depth: 1, height: 2 }, stripes: Math.round(length / 3) };
}
