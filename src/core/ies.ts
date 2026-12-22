import { newId } from './project';
import { summarize, type Photometry } from './photometry';
import { decodeText, repairName } from './text';
import { DEG } from './vec';

export class PhotometryError extends Error {}

/** Читает файл фотометрии IES (LM-63) или EULUMDAT (LDT). */
export function readPhotometry(bytes: Uint8Array, fileName: string): Photometry {
  const text = decodeText(bytes);
  const parsed = /^\s*IESNA|TILT\s*=/i.test(text) ? readIes(text) : readLdt(text);
  const base = fileName.replace(/(\.ies|\.ldt)+$/i, '');
  const photometry: Photometry = { ...parsed, id: newId('t'), name: repairName(parsed.name || base), source: fileName };
  const { peak } = summarize(photometry);
  if (!(peak > 0) || !(photometry.flux > 0)) throw new PhotometryError('В файле нет силы света или светового потока.');
  return photometry;
}

type Parsed = Omit<Photometry, 'id' | 'source'>;

/* ---------- IES LM-63 ---------- */

function readIes(text: string): Parsed {
  const lines = text.split(/\r\n|\r|\n/);
  const tilt = lines.findIndex((l) => /^\s*TILT\s*=/i.test(l));
  if (tilt < 0) throw new PhotometryError('Это не похоже на файл IES: нет строки TILT.');
  const keyword = (key: string) => {
    const line = lines.slice(0, tilt).find((l) => l.toUpperCase().includes(`[${key}]`));
    return line ? line.slice(line.indexOf(']') + 1).trim() : '';
  };

  const numbers = lines
    .slice(tilt + 1)
    .join(' ')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  if (numbers.some(Number.isNaN)) throw new PhotometryError('В таблице IES есть нечисловые значения.');
  let at = 0;
  const take = (n: number) => {
    if (at + n > numbers.length) throw new PhotometryError('Файл IES обрывается раньше времени.');
    return numbers.slice(at, (at += n));
  };
  if (/INCLUDE/i.test(lines[tilt]!)) {
    take(1);
    const pairs = take(1)[0]!;
    take(pairs * 2);
  }
  const [lamps, lumens, multiplier, nV, nH, type, units, width, length, height] = take(10) as number[];
  const [ballast, , watts] = take(3) as number[];
  const v = take(nV!);
  const h = take(nH!);
  const factor = multiplier! * ballast!;
  const table = h.map(() => take(nV!).map((cd) => cd * factor));

  const { c, g, candela } = type === 1 ? typeC(h, v, table) : typeAB(h, v, table, type!);
  const flux = lumens! > 0 ? lamps! * lumens! : integrate(c, g, candela);
  const metres = units === 1 ? 0.3048 : 1;
  const side = (d: number | undefined) => Math.max(0.05, Math.abs(d ?? 0) * metres);
  return {
    name: keyword('LUMINAIRE') || keyword('LUMCAT'),
    power: watts!,
    flux,
    size: [side(length), side(width), Math.max(0.05, Math.min(0.4, side(height)))],
    c,
    g,
    intensity: candela.map((cd) => (cd * 1000) / flux),
  };
}

interface Distribution {
  c: number[];
  g: number[];
  candela: number[];
}

/** Тип C: горизонтальные углы — это плоскости C. Недостающие достраиваются по симметрии. */
function typeC(h: number[], v: number[], table: number[][]): Distribution {
  const last = h[h.length - 1]!;
  const first = h[0]!;
  let planes: [number, number[]][] = h.map((a, i) => [a, table[i]!]);
  if (h.length === 1) planes = [[0, table[0]!]];
  else if (last <= 90.01) {
    planes = mirror(planes, 180);
    planes = mirror(planes, 360);
  } else if (first >= 89.9 && last <= 270.01) {
    planes = [...planes, ...planes.map(([a, r]): [number, number[]] => [540 - a, r])];
  } else if (last <= 180.01) planes = mirror(planes, 360);
  return assemble(planes, v);
}

const mirror = (planes: [number, number[]][], sum: number): [number, number[]][] => [
  ...planes,
  ...planes.map(([a, r]): [number, number[]] => [sum - a, r]),
];

/** Приводит плоскости к 0…360 без повторов и сортирует. */
function assemble(planes: [number, number[]][], g: number[]): Distribution {
  const unique = new Map<number, number[]>();
  for (const [a, row] of planes) unique.set(Math.round((((a % 360) + 360) % 360) * 1000) / 1000, row);
  const sorted = [...unique].sort((a, b) => a[0] - b[0]);
  const rows = g[0]! > 0.01 ? sorted.map(([, r]) => [r[0]!, ...r]) : sorted.map(([, r]) => r);
  return { c: sorted.map(([a]) => a), g: g[0]! > 0.01 ? [0, ...g] : g, candela: rows.flat() };
}

/**
 * Типы A и B — прожекторные системы, где углы отсчитываются от оси луча вправо и вверх.
 * Пересчитываются в C–γ с шагом 5° и 1°.
 */
function typeAB(h: number[], v: number[], table: number[][], type: number): Distribution {
  const sample = (hor: number, ver: number) => {
    const a = h[0]! >= 0 ? Math.abs(hor) : hor;
    const b = v[0]! >= 0 ? Math.abs(ver) : ver;
    if (a < h[0]! - 1e-6 || a > h[h.length - 1]! + 1e-6 || b < v[0]! - 1e-6 || b > v[v.length - 1]! + 1e-6) return 0;
    const [i, fi] = locate(h, a);
    const [j, fj] = locate(v, b);
    const p = table[i]!;
    const q = table[Math.min(i + 1, h.length - 1)]!;
    const k = Math.min(j + 1, v.length - 1);
    return (p[j]! * (1 - fj) + p[k]! * fj) * (1 - fi) + (q[j]! * (1 - fj) + q[k]! * fj) * fi;
  };
  const c = Array.from({ length: 72 }, (_, i) => i * 5);
  const g = Array.from({ length: 91 }, (_, i) => i);
  const candela = c.flatMap((ca) =>
    g.map((ga) => {
      const x = Math.sin(ga * DEG) * Math.cos(ca * DEG);
      const y = Math.sin(ga * DEG) * Math.sin(ca * DEG);
      const z = Math.cos(ga * DEG);
      return type === 2
        ? sample(Math.asin(x) / DEG, Math.atan2(y, z) / DEG)
        : sample(Math.atan2(x, z) / DEG, Math.asin(y) / DEG);
    }),
  );
  return { c, g, candela };
}

function locate(angles: number[], a: number): [number, number] {
  let i = 0;
  while (i < angles.length - 2 && angles[i + 1]! <= a) i++;
  const next = angles[i + 1];
  if (next === undefined) return [i, 0];
  return [i, Math.min(1, Math.max(0, (a - angles[i]!) / (next - angles[i]!)))];
}

/** Поток по силе света, лм: нужен для файлов с абсолютной фотометрией, где поток лампы не указан. */
function integrate(c: number[], g: number[], candela: number[]): number {
  const probe: Photometry = { id: '', name: '', source: '', power: 0, flux: 1, size: [0, 0, 0], c, g, intensity: candela };
  return summarize(probe).integral;
}

/* ---------- EULUMDAT ---------- */

function readLdt(text: string): Parsed {
  const lines = text.split(/\r\n|\r|\n/).map((l) => l.trim());
  const num = (i: number) => {
    const v = Number((lines[i] ?? '').replace(',', '.'));
    if (!Number.isFinite(v)) throw new PhotometryError('Это не похоже на файл IES или LDT.');
    return v;
  };
  const symmetry = num(2);
  const mc = num(3);
  const ng = num(5);
  if (mc < 1 || mc > 721 || ng < 2 || ng > 721 || symmetry < 0 || symmetry > 4) {
    throw new PhotometryError('Это не похоже на файл IES или LDT.');
  }
  const sets = num(25);
  let flux = 0;
  let power = 0;
  for (let s = 0; s < sets; s++) {
    flux += num(28 + s * 6);
    power += num(31 + s * 6);
  }
  const start = 26 + sets * 6 + 10;
  const c = Array.from({ length: mc }, (_, i) => num(start + i));
  const g = Array.from({ length: ng }, (_, i) => num(start + mc + i));
  const stored = symmetry === 0 ? mc : symmetry === 1 ? 1 : symmetry === 4 ? Math.floor(mc / 4) + 1 : Math.floor(mc / 2) + 1;
  const from = start + mc + ng;
  const rows = Array.from({ length: stored }, (_, i) => Array.from({ length: ng }, (_, j) => num(from + i * ng + j)));

  let planes: [number, number[]][];
  if (symmetry === 1) planes = [[0, rows[0]!]];
  else if (symmetry === 3) {
    // Симметрия относительно C90–C270: записаны плоскости от 270° через 0° до 90°.
    const offset = c.findIndex((a) => Math.abs(a - 270) < 0.01);
    const half = rows.map((r, i): [number, number[]] => [c[(offset + i) % mc]!, r]);
    planes = [...half, ...half.map(([a, r]): [number, number[]] => [180 - a, r])];
  } else {
    planes = rows.map((r, i) => [c[i]!, r]);
    if (symmetry === 4) planes = mirror(planes, 180);
    if (symmetry === 4 || symmetry === 2) planes = mirror(planes, 360);
  }
  const out = assemble(planes, g);
  const round = num(13) === 0;
  return {
    name: lines[8] ?? '',
    power,
    flux,
    size: [Math.max(0.05, num(12) / 1000), Math.max(0.05, (round ? num(12) : num(13)) / 1000), Math.max(0.05, Math.min(0.4, num(14) / 1000))],
    c: out.c,
    g: out.g,
    // EULUMDAT хранит силу света в канделах на 1000 лм — как и Photometry.
    intensity: out.candela,
  };
}
