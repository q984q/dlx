/** EULUMDAT (.ldt) photometry files. */
import type { LumType } from '../model';
import { expandPlanes } from './expand';

export function parseLdt(text: string, fileName: string): Omit<LumType, 'id'> {
  const lines = text.split(/\r\n|\r|\n/).map((l) => l.trim());
  const num = (k: number) => {
    const v = Number((lines[k] ?? '').replace(',', '.'));
    if (!Number.isFinite(v) || lines[k] === '') throw new Error(`Это не LDT-файл (строка ${k + 1}).`);
    return v;
  };
  const isym = num(2);
  const mc = num(3);
  const ng = num(5);
  const sets = num(25);
  if (!(isym >= 0 && isym <= 4 && mc >= 1 && mc <= 1000 && ng >= 2 && ng <= 1000 && sets >= 1 && sets <= 20)) {
    throw new Error('Некорректный заголовок LDT.');
  }
  const flux = Math.abs(num(26 + 2 * sets));
  const power = parseFloat((lines[26 + 5 * sets] ?? '').replace(',', '.')) || 0;
  let p = 26 + 6 * sets + 10;
  const take = (n: number) => Array.from({ length: n }, () => num(p++));
  const cAll = take(mc);
  const g = take(ng);
  const factor = num(23) || 1;

  // Which of the Mc planes are stored, by symmetry type (EULUMDAT specification).
  const quarter = mc / 4;
  const stored =
    isym === 0 ? cAll
    : isym === 1 ? [0]
    : isym === 2 ? cAll.slice(0, mc / 2 + 1)
    : isym === 3 ? Array.from({ length: mc / 2 + 1 }, (_, k) => cAll[(3 * quarter + k) % mc])
    : cAll.slice(0, quarter + 1);
  const values = stored.map(() => take(ng).map((v) => v * factor));
  const mirrors = (c: number) =>
    isym === 2 ? [360 - c] : isym === 3 ? [180 - c] : isym === 4 ? [180 - c, 180 + c, 360 - c] : [];
  return {
    name: lines[8] || fileName.replace(/\.ldt$/i, ''),
    photometry: expandPlanes(stored, values, mirrors, g),
    flux,
    power,
    lumArea: [num(15) / 1000, (num(16) || num(15)) / 1000],
    offset: 0,
    source: 'ldt',
  };
}
