/** IESNA LM-63 (Type C) photometry files. */
import type { LumType } from '../model';
import { expandPlanes, integrateFlux } from './expand';

export function parseIes(text: string, fileName: string): Omit<LumType, 'id'> {
  const lines = text.split(/\r\n|\r|\n/);
  const tiltAt = lines.findIndex((l) => /^\s*TILT\s*=/i.test(l));
  if (tiltAt < 0) throw new Error('Это не IES-файл: нет строки TILT=.');
  const keyword = (k: string) =>
    lines.slice(0, tiltAt).find((l) => l.toUpperCase().startsWith(`[${k}]`))?.slice(k.length + 2).trim();
  const tilt = lines[tiltAt].split('=')[1].trim().toUpperCase();
  const numbers = lines
    .slice(tiltAt + 1)
    .join(' ')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  let p = 0;
  const next = () => {
    const v = numbers[p++];
    if (!Number.isFinite(v)) throw new Error('IES-файл оборван или содержит не числа.');
    return v;
  };
  const take = (n: number) => Array.from({ length: n }, next);
  if (tilt === 'INCLUDE') {
    next();
    take(2 * next());
  } else if (tilt !== 'NONE') {
    throw new Error('IES с TILT из внешнего файла не поддерживается.');
  }
  const [lamps, lumens, multiplier, nV, nH, type, units, width, length] = take(9);
  next(); // luminous height
  const [ballast, lampFactor, watts] = take(3);
  if (type !== 1) throw new Error('Поддерживается только фотометрия типа C (файл типа A/B).');
  if (!(nV >= 2 && nH >= 1 && nV <= 1000 && nH <= 1000)) throw new Error('Некорректное число углов в IES.');
  const vertical = take(nV);
  const horizontal = take(nH);
  const scale = multiplier * (ballast || 1) * (lampFactor || 1);
  const candela = horizontal.map(() => take(nV).map((v) => v * scale));

  const first = horizontal[0];
  const last = horizontal[nH - 1];
  const mirrors = (c: number) => {
    if (nH === 1) return [];
    if (first === 0 && last === 90) return [180 - c, 180 + c, 360 - c];
    if (first === 0 && last === 180) return [360 - c];
    if (first === 90 && last === 270) return [180 - c];
    return [];
  };
  const measured = nH === 1 ? [0] : horizontal;
  const table = expandPlanes(measured, candela, mirrors, vertical);
  // lumens = -1 means absolute photometry: the flux is whatever the table integrates to.
  const flux = lumens > 0 ? lumens * Math.max(1, lamps) : integrateFlux(table);
  const metre = units === 1 ? 0.3048 : 1;
  return {
    name: keyword('LUMCAT') || keyword('LUMINAIRE') || fileName.replace(/\.ies$/i, ''),
    photometry: { ...table, i: table.i.map((row) => row.map((v) => (v * 1000) / flux)) },
    flux: Math.round(flux),
    power: watts,
    lumArea: [Math.abs(length) * metre, Math.abs(width) * metre],
    offset: 0,
    source: 'ies',
  };
}
