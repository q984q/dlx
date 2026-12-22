import type { Mast, Rect } from './project';

/**
 * Библиотека схем наведения: как проектировщик распределяет прожекторы по полю.
 * Схема задаёт только начальные точки прицеливания — дальше их уточняет оптимизатор,
 * но удачная схема выводит его из локального минимума, в который он иначе попадает.
 *
 * Все координаты — доли половины поля: −1 — левая (нижняя) бровка, 1 — правая (верхняя).
 * Поэтому схемы не зависят от размеров площадки и сами зеркалятся на симметричных мачтах.
 */

export type Aim = readonly [number, number];

/** Положение мачты относительно поля. */
export interface MastSpot {
  /** Куда от центра поля стоит мачта по длине: −1, 0 или 1. */
  sx: -1 | 0 | 1;
  /** То же по ширине. */
  sy: -1 | 0 | 1;
  /** Мачта вынесена за лицевую линию. */
  outX: boolean;
  /** Мачта вынесена за боковую линию. */
  outY: boolean;
}

export function mastSpot(m: Mast, pitch: Rect): MastSpot {
  const dx = m.x - pitch.cx;
  const dy = m.y - pitch.cy;
  const sign = (v: number): -1 | 0 | 1 => (v > 1e-6 ? 1 : v < -1e-6 ? -1 : 0);
  return {
    sx: sign(dx),
    sy: sign(dy),
    outX: Math.abs(dx) > pitch.l / 2 + 1e-6,
    outY: Math.abs(dy) > pitch.w / 2 + 1e-6,
  };
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Протяжённость по оси: от стороны мачты к противоположной, чтобы нумерация шла от неё. */
const span = (side: -1 | 0 | 1): [number, number] => (side === 0 ? [-1, 1] : [side, -side]);

/** Всё поле, но отсчитанное от стороны мачты: так схемы зеркалятся вместе с мачтами. */
const fullBox = (s: MastSpot): Box => {
  const [x0, x1] = span(s.sx);
  const [y0, y1] = span(s.sy);
  return { x0, x1, y0, y1 };
};

/** Дальняя от мачты часть поля: то, что она и должна освещать в первую очередь. */
function farBox(s: MastSpot): Box {
  if (s.outX && s.outY) return { x0: 0, x1: -s.sx, y0: 0, y1: -s.sy };
  if (s.outX && s.sx !== 0) return { x0: 0, x1: -s.sx, y0: -1, y1: 1 };
  if (s.outY && s.sy !== 0) return { x0: -1, x1: 1, y0: 0, y1: -s.sy };
  return fullBox(s);
}

const shrink = (b: Box, from: number, to: number): Box => ({
  x0: b.x0 + (b.x1 - b.x0) * from,
  x1: b.x0 + (b.x1 - b.x0) * to,
  y0: b.y0 + (b.y1 - b.y0) * from,
  y1: b.y0 + (b.y1 - b.y0) * to,
});

/**
 * Делит область на count зон и возвращает их середины. cols — сколько зон по длине:
 * 0 — подобрать по пропорциям области, 1 — полосами по глубине.
 */
function zones(b: Box, count: number, cols = 0): Aim[] {
  const aspect = Math.abs((b.x1 - b.x0) * 1.05) / Math.max(1e-6, Math.abs(b.y1 - b.y0));
  const n = Math.max(1, count);
  const c = cols || Math.max(1, Math.min(n, Math.round(Math.sqrt(n * aspect))));
  const rows = Math.ceil(n / c);
  const out: Aim[] = [];
  for (let k = 0; k < n; k++) {
    const row = Math.floor(k / c);
    const col = k % c;
    const fx = c === 1 ? 0.5 : (col + 0.5) / c;
    const fy = rows === 1 ? 0.5 : (row + 0.5) / rows;
    out.push([b.x0 + (b.x1 - b.x0) * fx, b.y0 + (b.y1 - b.y0) * fy]);
  }
  return out;
}

export interface AimScheme {
  id: string;
  name: string;
  /** Откуда взят приём. */
  note: string;
  /** Точка прицеливания для прожектора index из count на этой мачте. */
  aim(spot: MastSpot, index: number, count: number): Aim;
}

/**
 * Схемы собраны по практике проектирования футбольных стадионов: прожекторы делят поле на
 * зоны, и каждая зона освещается своим прибором. Разница между схемами — какую область делят
 * и как: по глубине полосами, по всей дальней половине, по диагонали в противоположный угол
 * или по всему полю.
 */
export const SCHEMES: readonly AimScheme[] = [
  {
    id: 'far-grid',
    name: 'Дальняя половина',
    note: 'Прожекторы делят дальнюю от мачты половину поля на зоны — основной приём для мачт по бровке.',
    aim: (spot, index, count) => zones(farBox(spot), count)[index] ?? [0, 0],
  },
  {
    id: 'far-bands',
    name: 'Полосами по глубине',
    note: 'Каждый прожектор получает свою полосу глубины на дальней половине: так ровнее по длине поля.',
    aim: (spot, index, count) => zones(farBox(spot), count, 1)[index] ?? [0, 0],
  },
  {
    id: 'diagonal',
    name: 'В противоположный угол',
    note: 'Угловые мачты светят в свой противоположный квадрант, ближе к его внешнему углу.',
    aim: (spot, index, count) => zones(shrink(farBox(spot), 0.45, 1), count)[index] ?? [0, 0],
  },
  {
    id: 'all',
    name: 'Всё поле',
    note: 'Прожекторы расходятся по всему полю, включая ближнюю к мачте половину.',
    aim: (spot, index, count) => zones(fullBox(spot), count)[index] ?? [0, 0],
  },
  {
    id: 'centre',
    name: 'По центру и краям',
    note: 'Основная часть прожекторов в середину поля, крайние — на бровки и за линии.',
    aim: (spot, index, count) => {
      const centre = zones(shrink(fullBox(spot), 0.28, 0.72), Math.max(1, Math.round(count * 0.7)));
      const edge = zones(fullBox(spot), Math.max(1, count - centre.length), 0);
      const list = [...centre, ...edge];
      return list[index] ?? [0, 0];
    },
  },
];

export const schemeById = (id: string): AimScheme | undefined => SCHEMES.find((s) => s.id === id);
