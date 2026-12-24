/**
 * Reader for DIALux 4.13 project files. The format is undocumented; everything here was
 * reverse engineered and is checked against results DIALux saved in real projects (see test/).
 */
import { unzlibSync } from 'fflate';
import type { Area, Grid, Luminaire, LumType, Mat3, Project, Vec3 } from '../model';
import { readEnclosure } from './acis';
import { Bin, DEF_TAG, classMarker, concat, u32le, utf16le } from './binary';
import { cleanName, parseLuminaireFile, type LuminaireFile } from './luminaireFile';
import { isOle, readOle } from './ole';

const OLE_MAGIC = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const isUnit = (v: Vec3) => Math.abs(dot(v, v) - 1) < 1e-6;
const isRotation = (m: Mat3) =>
  m.every(isUnit) && Math.abs(dot(m[0], m[1])) < 1e-6 && Math.abs(dot(m[0], m[2])) < 1e-6 && Math.abs(dot(m[1], m[2])) < 1e-6;
const vec = (b: Bin, o: number): Vec3 => [b.f64(o), b.f64(o + 8), b.f64(o + 16)];

/** Strings following every definition marker of a class. */
function namedObjects(b: Bin, cls: string) {
  const marker = classMarker(cls);
  return b.findAll(marker).map((at) => ({ at, name: cleanName(b.str(at + marker.length)?.s ?? '') }));
}

const lastBefore = <T extends { at: number }>(list: T[], o: number): T | undefined => {
  let found: T | undefined;
  for (const item of list) if (item.at < o) found = item;
  return found;
};

function embeddedLuminaires(b: Bin, warnings: string[]): LuminaireFile[] {
  const out: LuminaireFile[] = [];
  for (const at of b.findAll(OLE_MAGIC)) {
    const size = b.u32(at - 4);
    if (!(size >= 512 && at + size <= b.length) || !isOle(b.bytes, at)) continue;
    try {
      out.push(parseLuminaireFile(b.bytes.subarray(at, at + size)));
    } catch (e) {
      warnings.push(`Встроенный светильник пропущен: ${(e as Error).message}.`);
    }
  }
  return out;
}

interface RawLuminaire {
  name: string;
  rot: Mat3;
  pos: Vec3;
  factor: number;
  power: number;
  flux: number;
}

function placedLuminaires(b: Bin, warnings: string[]): RawLuminaire[] {
  const marker = classMarker('CUndoableAcisTransform');
  const transforms = b.findAll(marker);
  const names = namedObjects(b, 'CLumPositionWithIface');
  const one = new Uint8Array(new Float64Array([1]).buffer);
  const out: RawLuminaire[] = [];
  transforms.forEach((at, k) => {
    const o = at + marker.length;
    const rot: Mat3 = [vec(b, o), vec(b, o + 24), vec(b, o + 48)];
    if (!isRotation(rot)) return;
    const pos = vec(b, o + 72);
    const next = transforms[k + 1] ?? b.length;
    // The lamp record "factor, watts, lumens" marks a transform that belongs to a placed luminaire.
    for (const i of b.findAll(one, o, next)) {
      const power = b.f64(i + 8);
      const flux = b.f64(i + 16);
      if (b.u32(i - 4) !== 0 || !(power > 1 && power < 20000 && flux > 100 && flux < 1e7)) continue;
      if (!(flux / power > 10 && flux / power < 400)) continue;
      const named = lastBefore(names, at) ?? names[0];
      out.push({ name: named?.name ?? '', rot, pos, factor: 1, power, flux });
      break;
    }
  });
  if (names.length !== out.length) {
    warnings.push(`В проекте ${names.length} позиций светильников, распознано ${out.length}. Проверьте расстановку.`);
  }
  return out;
}

function maintenanceFactor(b: Bin): number {
  const value = (key: string) => {
    const needle = concat(u32le(key.length), utf16le(key), u32le(1), classMarker('CAnythingBasicWithIface'));
    const at = b.findAll(needle)[0];
    return at === undefined ? NaN : b.f64(at + needle.length + 8);
  };
  const ratio = value('IllumMaintenance') / value('IllumNew');
  return ratio >= 0.3 && ratio <= 1 ? Math.round(ratio * 1000) / 1000 : 0.8;
}

interface Rect {
  at: number;
  end: number;
  center: Vec3;
  ax: Vec3;
  ay: Vec3;
  width: number;
  height: number;
}

/** Records "[1][t][1][r0][1][r1][1][r2] <tag> W H 0": calculation grids and sports areas. */
function rectangles(b: Bin): Rect[] {
  const out: Rect[] = [];
  for (const e of b.findAll(DEF_TAG)) {
    const i = e - 84;
    if (i < 24 || b.u32(i) !== 1 || b.u32(i + 28) !== 1 || b.u32(i + 56) !== 1) continue;
    const rot: Mat3 = [vec(b, i + 4), vec(b, i + 32), vec(b, i + 60)];
    if (!isRotation(rot)) continue;
    const [width, height, zero] = vec(b, e + 4);
    const center = vec(b, i - 24);
    if (!(width > 0.01 && width < 1e4 && height > 0.01 && height < 1e4 && Math.abs(zero) < 1e-9)) continue;
    if (!center.every((v) => Number.isFinite(v) && Math.abs(v) < 1e5)) continue;
    out.push({ at: i - 24, end: e, center, ax: rot[0], ay: rot[1], width, height });
  }
  return out;
}

/** Number of grid points, derived from the stored cell size. */
function cellCount(b: Bin, r: Rect): { nx: number; ny: number; at: number } | null {
  for (let o = r.end + 28; o < r.end + 0x100 && o + 16 <= b.length; o++) {
    const a = b.f64(o);
    const c = b.f64(o + 8);
    if (!(a > 0.05 && a <= r.width + 1e-9 && c > 0.05 && c <= r.height + 1e-9)) continue;
    const nx = Math.round(r.width / a);
    const ny = Math.round(r.height / c);
    if (Math.abs(r.width / a - nx) > 1e-6 || Math.abs(r.height / c - ny) > 1e-6) continue;
    if (nx >= 1 && ny >= 1 && nx <= 1000 && ny <= 1000 && nx * ny > 1) return { nx, ny, at: o };
  }
  return null;
}

function savedValues(b: Bin, from: number, count: number): number[] | undefined {
  const header = concat(u32le(0), u32le(1), u32le(0), u32le(count));
  const at = b.findAll(header, from, Math.min(b.length, from + 0x400))[0];
  if (at === undefined) return undefined;
  const values = b.f64s(at + header.length, count);
  const valid = values.every((v) => Number.isFinite(v) && v >= 0 && v < 1e7);
  return valid && values.some((v) => v > 0.01) ? values : undefined;
}

function gridsAndField(b: Bin): { grids: Grid[]; field?: Area } {
  const gridNames = namedObjects(b, 'CUserDefinedGridWithIface');
  const areaNames = namedObjects(b, 'CSportsAreaWithIface');
  const grids: Grid[] = [];
  const areas: Area[] = [];
  const seen = new Set<string>();
  for (const r of rectangles(b)) {
    const shape = { center: r.center, ax: r.ax, ay: r.ay, width: r.width, height: r.height };
    const cells = cellCount(b, r);
    if (!cells) {
      areas.push({ name: lastBefore(areaNames, r.at)?.name ?? 'Площадка', ...shape });
      continue;
    }
    const { nx, ny } = cells;
    const name = lastBefore(gridNames, r.at)?.name || `Растр ${grids.length + 1}`;
    const key = [name, ...r.center.map((v) => v.toFixed(3)), r.width.toFixed(3), r.height.toFixed(3), nx, ny].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    grids.push({ id: `g${grids.length}`, name, ...shape, nx, ny, saved: savedValues(b, cells.at, nx * ny) });
  }
  const largestGrid = [...grids].sort((p, q) => p.width * p.height - q.width * q.height).at(-1);
  const field = areas[0] ?? (largestGrid && { ...largestGrid, name: 'Площадка' });
  return { grids, field: field && { name: field.name, center: field.center, ax: field.ax, ay: field.ay, width: field.width, height: field.height } };
}

/** Title and last-saved time from the OLE summary property set. */
function summary(stream: Uint8Array | undefined): { title?: string; savedAt?: string } {
  if (!stream || stream.length < 48) return {};
  const b = new Bin(stream);
  const section = b.u32(44);
  const count = b.u32(section + 4);
  const out: { title?: string; savedAt?: string } = {};
  for (let k = 0; k < Math.min(count, 64); k++) {
    const id = b.u32(section + 8 + 8 * k);
    const at = section + b.u32(section + 12 + 8 * k);
    const type = b.u32(at) & 0xffff;
    // VT_LPSTR (30) counts bytes and VT_LPWSTR (31) counts characters; DIALux writes UTF-16 in both.
    if (id === 2 && (type === 30 || type === 31)) {
      const size = b.u32(at + 4) * (type === 31 ? 2 : 1);
      const text = new TextDecoder('utf-16le').decode(stream.subarray(at + 8, at + 8 + size));
      // DIALux writes the title with a stray control character at the end.
      // eslint-disable-next-line no-control-regex
      out.title = text.split(/[\u0000\u001f]/)[0].trim();
    }
    if (id === 13 && type === 64) {
      const ms = (b.u32(at + 8) * 2 ** 32 + b.u32(at + 4)) / 1e4 - 11644473600000;
      if (ms > 0) out.savedAt = new Date(ms).toISOString();
    }
  }
  return out;
}

/** Luminaires closer than this (in plan) share a mast. */
export const MAST_RADIUS = 2.5;

export function parseDlx(data: Uint8Array, fileName: string): Project {
  const ole = readOle(data);
  const packed = ole.get('ProjectData0/CONTENTS');
  if (!packed) throw new Error('В файле нет данных проекта DIALux 4 (ProjectData0).');
  const unpacked = unzlibSync(packed);
  const b = new Bin(unpacked);
  const warnings: string[] = [];
  const files = embeddedLuminaires(b, warnings);
  const raw = placedLuminaires(b, warnings);

  const types: LumType[] = [];
  const overridden = new Set<string>();
  const typeFor = (lum: RawLuminaire) => {
    const byName = files.filter((f) => f.names.includes(lum.name));
    const candidates = byName.length ? byName : files;
    const file = [...candidates].sort((p, q) => Math.abs(p.power - lum.power) - Math.abs(q.power - lum.power))[0];
    if (!file) return undefined;
    const id = `t${files.indexOf(file)}`;
    // DIALux lets the user type in a lamp flux that differs from the photometry file.
    if (Math.abs(lum.flux / file.flux - 1) > 0.05 && !overridden.has(id)) {
      overridden.add(id);
      warnings.push(
        `${lum.name}: в проекте задан поток ${Math.round(lum.flux)} лм, а в файле светильника ${Math.round(file.flux)} лм. ` +
          'Расчёт идёт по потоку из проекта, как в DIALux.',
      );
    }
    if (!types.some((t) => t.id === id)) {
      types.push({
        id,
        name: lum.name || file.names[0] || 'Светильник',
        photometry: file.photometry,
        flux: lum.flux,
        power: lum.power,
        lumArea: file.lumArea,
        offset: file.offset,
        source: 'dlx',
      });
    }
    return id;
  };

  const masts: Vec3[] = [];
  const lums: Luminaire[] = [];
  for (const r of raw) {
    const typeId = typeFor(r);
    if (!typeId) continue;
    let poleId = masts.findIndex((m) => Math.hypot(m[0] - r.pos[0], m[1] - r.pos[1]) < MAST_RADIUS);
    if (poleId < 0) poleId = masts.push(r.pos) - 1;
    lums.push({ id: lums.length, poleId, typeId, pos: r.pos, rot: r.rot, flux: r.flux, power: r.power, factor: r.factor });
  }
  if (raw.length && !lums.length) warnings.push('Не найдены фотометрические данные светильников.');

  const { grids, field } = gridsAndField(b);
  // A tent or a dome is a CAD body too: the one that holds the floodlights.
  const shell = lums.length
    ? readEnclosure(new TextDecoder('latin1').decode(unpacked), {
        lums: lums.map((l) => l.pos),
        name: /dome|купол|шат|tent/i.test(fileName) ? 'Купол' : 'Оболочка',
      })
    : undefined;
  const info = summary(ole.get('\u0005SummaryInformation'));
  return {
    format: 'dlx-web/1',
    // DIALux's default title ("Проект 1") says less than the file name.
    name: info.title && !/^Проект\s*\d*$/.test(info.title) ? info.title : fileName.replace(/\.dlx$/i, ''),
    source: fileName,
    savedAt: info.savedAt,
    maintenance: maintenanceFactor(b),
    types,
    lums,
    grids,
    field,
    shell,
    warnings,
  };
}
