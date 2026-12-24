import type { Photometry } from '../model';
import { Bin } from './binary';
import { readOle } from './ole';

export interface LuminaireFile {
  names: string[];
  power: number;
  flux: number;
  lumArea: [number, number];
  offset: number;
  photometry: Photometry;
}

/** DIALux decodes a GBK "°" in Chinese IES file names as Cyrillic "Ўг". */
export const cleanName = (s: string) => s.replace(/Ўг/g, '°').replace(/\s+/g, ' ').trim();

const ascendingFromZero = (a: number[]) => a[0] === 0 && a.every((v, k) => k === 0 || v > a[k - 1]);

function parsePhotometry(bytes: Uint8Array): Photometry {
  const b = new Bin(bytes);
  // Source file path at 0x80, then three strings, then nC, nG, 0, ten doubles and the tables.
  let o = 0x80;
  for (let k = 0; k < 4; k++) {
    const s = b.str(o);
    if (!s) throw new Error('не распознана таблица силы света');
    o = s.end;
  }
  const nC = b.u32(o);
  const nG = b.u32(o + 4);
  o += 12 + 80;
  if (!(nC >= 1 && nC <= 721 && nG >= 2 && nG <= 721) || o + 8 * (nC + nG + nC * nG) > b.length) {
    throw new Error('не распознана таблица силы света');
  }
  const c = b.f64s(o, nC);
  o += 8 * nC;
  const g = b.f64s(o, nG);
  o += 8 * nG;
  if (!ascendingFromZero(c) || !ascendingFromZero(g)) throw new Error('не распознаны углы таблицы силы света');
  const i = c.map((_, k) => b.f64s(o + 8 * nG * k, nG));
  return { c, g, i };
}

export function parseLuminaireFile(bytes: Uint8Array): LuminaireFile {
  const ole = readOle(bytes);
  const get = (path: string) => {
    const s = ole.get(path);
    if (!s) throw new Error(`в файле светильника нет потока ${path}`);
    return new Bin(s);
  };
  const data = get('DataItem0/CONTENTS');
  const names: string[] = [];
  for (let o = 0; o + 4 < data.length; o++) {
    const n = data.u32(o);
    if (n < 3 || n > 200) continue;
    const s = data.str(o);
    if (s && /^[\x20-\x7e\u00a0-\u00ff\u0400-\u04ff\u2010-\u2122]+$/.test(s.s)) {
      names.push(cleanName(s.s));
      o = s.end - 1;
    }
  }
  const lamp = get('DataItem0/LightEmittingObj0/LampData0/CONTENTS');
  const body = get('DataItem0/LightEmittingObj0/CONTENTS');
  const finite = (v: number, fallback: number) => (Number.isFinite(v) && v >= 0 && v < 100 ? v : fallback);
  return {
    names,
    power: lamp.f64(0x18),
    flux: lamp.f64(0x30),
    lumArea: [finite(body.f64(0x50), 0), finite(body.f64(0x58), 0)],
    offset: finite(body.f64(0x90), 0),
    photometry: parsePhotometry(get('DataItem0/LightEmittingObj0/PhotometricObj/CONTENTS').bytes),
  };
}
