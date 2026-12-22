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

/* ---------- зоны → прожекторы ---------- */

export interface ZoneShare {
  mastId: string;
  count: number;
}

export interface ZoneCell {
  /** -1, 0 или 1: столбец слева направо. */
  col: -1 | 0 | 1;
  /** -1, 0 или 1: строка снизу вверх. */
  row: -1 | 0 | 1;
  name: string;
  /** Сколько прожекторов каждой мачты целится в эту зону. */
  shares: ZoneShare[];
}

export interface ZoneMap {
  /** Девять зон поля; порядок — снизу вверх, слева направо. */
  zones: ZoneCell[];
  /** Прожекторы, которые светят мимо поля. */
  outside: number;
}

const CELLS: { col: -1 | 0 | 1; row: -1 | 0 | 1 }[] = [-1, 0, 1].flatMap((row) =>
  ([-1, 0, 1] as const).map((col) => ({ col, row: row as -1 | 0 | 1 })),
);

/** Какая мачта в какую зону светит: по этой карте видно, кто закрывает угол, а кто центр. */
export function zoneMap(project: { pitch: PitchRect; masts: { id: string }[]; luminaires: { mastId: string; aim: readonly [number, number, number] }[] }): ZoneMap {
  const zones: ZoneCell[] = CELLS.map(({ col, row }) => ({
    col,
    row,
    name: NAMES[`${col},${row}`] ?? 'центр поля',
    shares: [],
  }));
  let outside = 0;
  for (const m of project.masts) {
    const counts = new Map<string, number>();
    for (const l of project.luminaires) {
      if (l.mastId !== m.id) continue;
      const dx = (l.aim[0] - project.pitch.cx) / Math.max(project.pitch.l / 2, 0.01);
      const dy = (l.aim[1] - project.pitch.cy) / Math.max(project.pitch.w / 2, 0.01);
      if (Math.abs(dx) > 1.02 || Math.abs(dy) > 1.02) {
        outside++;
        continue;
      }
      const key = `${band(dx)},${band(dy)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of counts) {
      const zone = zones.find((z) => `${z.col},${z.row}` === key);
      if (zone) zone.shares.push({ mastId: m.id, count });
    }
  }
  return { zones, outside };
}
