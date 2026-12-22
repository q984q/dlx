import { unzlibSync } from 'fflate';
import { isCfb, readCfb } from './cfb.ts';
import { Reader, readOleLuminaire } from './ole-luminaire.ts';
import type { Photometry } from './photometry.ts';
import { isMirrored } from './symmetry.ts';
import { newId, standardGridCounts, type CalcGrid, type Luminaire, type Mast, type Project, type Rect } from './project.ts';
import { repairName } from './text.ts';
import { add, dot, frameFromAim, scale, type Vec3, DEG } from './vec.ts';

/**
 * Импорт проектов DIALux 4 (.dlx).
 *
 * Файл — OLE-контейнер, сцена лежит в потоке ProjectData0/CONTENTS, сжатом zlib. Внутри идут
 * записи сериализованных объектов: «1, имя класса, 04 00 16 05, данные» для нового объекта и
 * «2, имя класса, номер» для ссылки на уже записанный. Номер — порядок создания объекта в файле.
 * Формат закрытый, поэтому читается только то, что нужно для расчёта, а разбор проверен
 * сравнением с освещённостью, которую DIALux сохранил в тех же файлах.
 */

/** Метка версии после имени класса: 04 00 16 05. Средний байт зависит от сборки DIALux, поэтому проверяем его диапазоном. */
const isVersion = (b: Uint8Array, at: number) =>
  b[at] === 0x04 && b[at + 1] === 0x00 && b[at + 3] === 0x05 && b[at + 2]! >= 0x10 && b[at + 2]! <= 0x40;
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export class DlxError extends Error {}

interface RecordInfo {
  start: number;
  /** Начало данных нового объекта. */
  data: number;
  name: string;
  isNew: boolean;
  /** Сквозной номер объекта: свой для нового, чужой для ссылки. */
  index: number;
}

export function readDlx(bytes: Uint8Array): { project: Project; preview: Uint8Array | null } {
  if (!isCfb(bytes)) {
    throw new DlxError('Это не проект DIALux 4. Проекты DIALux evo (.evo) устроены иначе и пока не открываются.');
  }
  const streams = readCfb(bytes);
  const packed = streams.get('ProjectData0/CONTENTS');
  if (!packed) throw new DlxError('В файле нет данных проекта DIALux 4.');
  let scene: Uint8Array;
  try {
    scene = unzlibSync(packed);
  } catch {
    throw new DlxError('Файл повреждён: данные проекта не распаковываются.');
  }
  return { project: readScene(scene), preview: streams.get('Previews/256') ?? null };
}

function readScene(scene: Uint8Array): Project {
  const view = new DataView(scene.buffer, scene.byteOffset, scene.byteLength);
  const records = scanRecords(scene, view);
  const objects = records.filter((r) => r.isNew);
  const recordOf = new Map<number, number>();
  records.forEach((r, k) => r.isNew && recordOf.set(r.index, k));

  const types = readTypes(scene, view, objects);
  const { masts, luminaires } = readLuminaires(scene, view, records, recordOf, types);

  const grids = readGrids(scene, view, objects);
  const floors = readFloors(scene, objects);
  // Файл без прожекторов всё равно открываем: поле и сетку видно, прожекторы можно добавить.
  if (luminaires.length === 0 && floors.length === 0 && grids.length === 0) {
    throw new DlxError('В файле нет ни поля, ни сетки, ни прожекторов — похоже, это не проект DIALux 4.');
  }
  const pitch = pickPitch(floors, grids, luminaires);
  const ground = pickGround(floors, pitch);
  if (grids.length === 0) grids.push(defaultGrid(pitch));

  const title = objects[0]?.name === 'CProjectWithIface' ? safeString(scene, objects[0].data) : '';
  const primary = grids.find((g) => g.dialux && /PA/.test(g.name)) ?? grids.find((g) => g.dialux) ?? grids[0]!;
  const out: Project = {
    version: 1,
    info: { name: /^(Проект|Project) \d+$/.test(title) ? '' : repairName(title), object: '', customer: '', author: '' },
    pitch,
    ground,
    maintenance: readMaintenance(view, objects),
    types: [...types.values()],
    masts,
    luminaires,
    grids,
    gridId: primary.id,
    normId: '',
    custom: { avg: 200, u2: 0.6, gr: 50 },
    symmetric: false,
  };
  // Связывать ли правки с зеркальными прожекторами: смотрим, так ли они расставлены.
  out.symmetric = isMirrored(out);
  return out;
}

export function defaultGrid(pitch: Rect, name = 'Игровое поле'): CalcGrid {
  const { nx, ny } = standardGridCounts(pitch.l, pitch.w);
  return { id: newId('g'), name, rect: { ...pitch }, z: 0, nx, ny, edge: false };
}

/* ---------- записи объектов ---------- */

const isAlnum = (b: number) => (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122);
const matches = (b: Uint8Array, at: number, pattern: number[]) => pattern.every((v, i) => b[at + i] === v);

export function scanRecords(b: Uint8Array, view: DataView): RecordInfo[] {
  const out: RecordInfo[] = [];
  const classes = new Set<string>();
  let created = 0;
  let p = 16;
  while (p + 16 < b.length) {
    const kind = b[p]!;
    const n = b[p + 4]!;
    const header =
      (kind === 1 || kind === 2) &&
      b[p + 1] === 0 && b[p + 2] === 0 && b[p + 3] === 0 &&
      n >= 4 && n <= 64 &&
      b[p + 5] === 0 && b[p + 6] === 0 && b[p + 7] === 0 &&
      b[p + 8]! >= 65 && b[p + 8]! <= 90;
    if (!header) {
      p++;
      continue;
    }
    const end = p + 8 + n * 2;
    let name = '';
    for (let q = p + 8; q < end; q += 2) {
      if (!isAlnum(b[q]!) || b[q + 1] !== 0) {
        name = '';
        break;
      }
      name += String.fromCharCode(b[q]!);
    }
    if (!name) {
      p++;
      continue;
    }
    const versioned = isVersion(b, end);
    if (kind === 1 && (versioned || name === 'CPersistAcisBody')) {
      classes.add(name);
      out.push({ start: p, data: versioned ? end + 4 : end, name, isNew: true, index: created++ });
      p = end;
    } else if (kind === 2 && classes.has(name)) {
      out.push({ start: p, data: end + 4, name, isNew: false, index: view.getUint32(end, true) });
      p = end;
    } else {
      p = end;
    }
  }
  return out;
}

function safeString(b: Uint8Array, at: number): string {
  try {
    return new Reader(b, at).str();
  } catch {
    return '';
  }
}

/* ---------- светильники ---------- */

function readTypes(b: Uint8Array, view: DataView, objects: RecordInfo[]): Map<number, Photometry> {
  const documents: Uint8Array[] = [];
  for (let p = 0; p + 512 < b.length; p++) {
    if (b[p] !== 0xd0 || !matches(b, p, OLE_SIGNATURE)) continue;
    const size = view.getUint32(p - 4, true);
    if (size < 512 || p + size > b.length) continue;
    documents.push(b.slice(p, p + size));
    p += size - 1;
  }
  const typeObjects = objects.filter((o) => o.name === 'CLuminaireTypeWithIface');
  const sizes = readHousings(b, objects);
  const out = new Map<number, Photometry>();
  typeObjects.forEach((o, i) => {
    const document = documents[i];
    if (!document) return;
    const base = readOleLuminaire(document);
    const name = repairName(safeString(b, o.data));
    out.set(o.index, { id: newId('t'), ...base, name: name || base.name, size: sizes.get(o.index) ?? [0.4, 0.4, 0.1] });
  });
  return out;
}

const ACIS_POINT = /point \$-1 -1 -1 \$-1 ([-\d.eE+]+) ([-\d.eE+]+) ([-\d.eE+]+)/g;

function acisPoints(b: Uint8Array, from: number): Vec3[] {
  // Геометрия тел записана текстом ACIS SAT, он кончается строкой End-of-ACIS-data.
  let text = '';
  for (let at = from; at < b.length && at < from + 400_000; at += 8192) {
    text += String.fromCharCode(...b.subarray(at, Math.min(b.length, at + 8192)));
    const end = text.indexOf('End-of-ACIS-data');
    if (end >= 0) {
      text = text.slice(0, end);
      break;
    }
  }
  return [...text.matchAll(ACIS_POINT)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])] as const);
}

function extent(points: Vec3[]) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, p[k]!);
      hi[k] = Math.max(hi[k]!, p[k]!);
    }
  }
  return { lo, hi };
}

/** Корпус каждого типа: первое тело ACIS после его записи. */
function readHousings(b: Uint8Array, objects: RecordInfo[]): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>();
  let type = -1;
  for (const o of objects) {
    if (o.name === 'CLuminaireTypeWithIface') type = o.index;
    if (o.name !== 'CPersistAcisBody' || type < 0 || out.has(type)) continue;
    const points = acisPoints(b, o.data);
    if (points.length < 4) continue;
    const { lo, hi } = extent(points);
    out.set(type, [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!]);
  }
  return out;
}

function readLuminaires(
  b: Uint8Array,
  view: DataView,
  records: RecordInfo[],
  recordOf: Map<number, number>,
  types: Map<number, Photometry>,
): { masts: Mast[]; luminaires: Luminaire[] } {
  const starts = records.map((r, k) => (r.isNew && r.name === 'CLumPositionWithIface' ? k : -1)).filter((k) => k >= 0);
  const masts: Mast[] = [];
  const luminaires: Luminaire[] = [];

  starts.forEach((k, n) => {
    const volume = records.slice(k + 1, k + 4).find((r) => r.name === 'CBasicVolume');
    const type = records.slice(k + 1).find((r) => r.name === 'CLuminaireTypeWithIface');
    const at = volume && recordOf.get(volume.index);
    const placement = at === undefined ? undefined : records.slice(at, at + 40).find((r) => r.isNew && r.name === 'CUndoableAcisTransform');
    const photometry = type && types.get(type.index);
    if (!placement || !photometry) return;

    // Матрица: строки — оси светильника, затем точка крепления. Свет идёт против оси z.
    const m = Array.from({ length: 12 }, (_, i) => view.getFloat64(placement.data + i * 8, true));
    if (!m.every(Number.isFinite)) return;
    const axisX: Vec3 = [m[0]!, m[1]!, m[2]!];
    const dir: Vec3 = [-m[6]!, -m[7]!, -m[8]!];
    const pos: Vec3 = [m[9]!, m[10]!, m[11]!];
    // Луч вниз — до земли, луч вверх или в горизонт — условные 50 м.
    const reach = dir[2] < -0.02 ? -pos[2] / dir[2] : 50;
    const aim = tidy(add(pos, scale(dir, reach)));
    const canonical = frameFromAim(pos, aim);
    const roll = Math.atan2(dot(axisX, canonical.y), dot(axisX, canonical.x)) / DEG;

    const segmentEnd = starts[n + 1] !== undefined ? records[starts[n + 1]!]!.start : b.length;
    const flux = readFlux(b, view, records[k]!.start, segmentEnd);

    let mast = masts.find((q) => Math.hypot(q.x - pos[0], q.y - pos[1]) < 1.5 && Math.abs(q.h - pos[2]) < 3);
    if (!mast) {
      mast = { id: newId('m'), name: '', x: pos[0], y: pos[1], h: pos[2] };
      masts.push(mast);
    }
    luminaires.push({
      id: newId('l'),
      mastId: mast.id,
      typeId: photometry.id,
      pos: tidy(pos),
      aim,
      roll: Math.abs(roll) < 0.01 ? 0 : Math.round(roll * 100) / 100,
      ...(flux && Math.abs(flux - photometry.flux) > 0.5 ? { flux } : {}),
    });
  });

  for (const mast of masts) {
    const own = luminaires.filter((l) => l.mastId === mast.id);
    const mean = (k: 0 | 1 | 2) => own.reduce((s, l) => s + l.pos[k], 0) / own.length;
    mast.x = tidyNumber(mean(0));
    mast.y = tidyNumber(mean(1));
    mast.h = tidyNumber(mean(2));
  }
  nameMasts(masts);
  return { masts, luminaires };
}

/** Убирает шум последних знаков: 17,500000000003 → 17,5. */
const tidyNumber = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};
const tidy = (v: Vec3): Vec3 => [tidyNumber(v[0]), tidyNumber(v[1]), tidyNumber(v[2])];

/** Номера по часовой стрелке от левого верхнего угла, как на чертеже. */
export function nameMasts(masts: Mast[]): void {
  const cx = masts.reduce((s, m) => s + m.x, 0) / masts.length;
  const cy = masts.reduce((s, m) => s + m.y, 0) / masts.length;
  const turn = (m: Mast) => (Math.atan2(m.x - cx, m.y - cy) + 2 * Math.PI + 1e-6) % (2 * Math.PI);
  const from = Math.min(...masts.map((m) => (turn(m) > Math.PI + 1e-3 ? turn(m) - 2 * Math.PI : turn(m))));
  masts.sort((a, b) => ((turn(a) - from + 4 * Math.PI) % (2 * Math.PI)) - ((turn(b) - from + 4 * Math.PI) % (2 * Math.PI)));
  masts.forEach((m, i) => (m.name = `М${i + 1}`));
}

/**
 * Поток лампы у каждого светильника свой: в проекте его могли заменить вручную.
 * В записи светильника подряд лежат три числа: 1,0 (доля потока), мощность и поток.
 */
function readFlux(b: Uint8Array, view: DataView, from: number, to: number): number | null {
  for (let p = from + 4; p + 24 < Math.min(to, from + 12_000); p++) {
    if (b[p + 7] !== 0x3f || b[p + 6] !== 0xf0 || view.getUint32(p - 4, true) !== 0 || view.getFloat64(p, true) !== 1) continue;
    const power = view.getFloat64(p + 8, true);
    const flux = view.getFloat64(p + 16, true);
    if (power > 1.5 && power < 1e5 && flux > 100 && flux < 1e8) return flux;
  }
  return null;
}

/* ---------- расчётные сетки ---------- */

function readGrids(b: Uint8Array, view: DataView, objects: RecordInfo[]): CalcGrid[] {
  const out: CalcGrid[] = [];
  objects.forEach((o) => {
    // Сетки бывают пользовательские, уличные и спортивные: внутреннее устройство у них общее.
    if (!/(UserDefined|Street|Sports|Standard).*Grid.*WithIface$/.test(o.name)) return;
    const name = safeString(b, o.data);
    const place = findPlacement(b, view, o.data, o.data + 4000);
    if (!place) return;
    const counts = findCounts(b, view, place);
    if (!counts) return;
    const { nx, ny, edge, values } = counts;
    out.push({
      id: newId('g'),
      name: gridName(name),
      rect: { cx: tidyNumber(place.center[0]), cy: tidyNumber(place.center[1]), l: round2(place.size[0]), w: round2(place.size[1]) },
      z: tidyNumber(place.center[2]),
      nx,
      ny,
      edge,
      ...(values ? { dialux: statsOf(values) } : {}),
    });
  });
  return out;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function gridName(raw: string): string {
  const name = raw.replace(/Т\s*A\)/i, 'TA)');
  if (/\(PA\)/.test(name)) return 'Поле (PA)';
  if (/\(TA\)/.test(name)) return 'Поле с забегами (TA)';
  return repairName(name.replace(/^Расчетный растр/, 'Сетка'));
}

function statsOf(values: number[]) {
  return {
    avg: values.reduce((s, v) => s + v, 0) / values.length,
    min: Math.min(...values),
    max: Math.max(...values),
    values,
  };
}

/** Положение: версия, 1, центр, три оси (перед каждой 1), версия, размеры. */
function findPlacement(b: Uint8Array, view: DataView, from: number, to: number) {
  for (let p = from; p + 160 < Math.min(to, b.length); p++) {
    if (!isVersion(b, p) || view.getUint32(p + 4, true) !== 1 || view.getUint32(p + 32, true) !== 1) continue;
    const r = new Reader(b, p + 8);
    const center = r.f64s(3);
    const ax = (r.u32(), r.f64s(3));
    const ay = (r.u32(), r.f64s(3));
    r.u32();
    r.f64s(3);
    if (!isVersion(b, r.at)) continue;
    r.at += 4;
    const size = r.f64s(3);
    const aligned = Math.abs(ax[0]!) > 0.999 && Math.abs(ay[1]!) > 0.999;
    if (!aligned || !(size[0]! > 0) || !(size[1]! > 0)) return null;
    return { center: center as [number, number, number], size: size as [number, number, number], after: r.at };
  }
  return null;
}

/** После положения лежат число точек, признак «по краям», шаг и, если проект считали, сами значения. */
function findCounts(b: Uint8Array, view: DataView, place: { size: number[]; after: number }) {
  const limit = Math.min(place.after + 1500, b.length - 400);
  for (let p = place.after; p < limit; p++) {
    const nx = view.getUint32(p, true);
    const ny = view.getUint32(p + 4, true);
    if (nx < 2 || ny < 2 || nx > 400 || ny > 400) continue;
    const ex = b[p + 20]!;
    const ey = b[p + 21]!;
    if (ex > 1 || ey > 1) continue;
    const sx = view.getFloat64(p + 22, true);
    const sy = view.getFloat64(p + 30, true);
    if (Math.abs(sx - place.size[0]! / (nx - ex)) > 1e-5 || Math.abs(sy - place.size[1]! / (ny - ey)) > 1e-5) continue;
    return { nx, ny, edge: ex === 1, values: findValues(b, view, p, nx * ny) };
  }
  return null;
}

function findValues(b: Uint8Array, view: DataView, at: number, n: number): number[] | null {
  for (let p = at + 200; p < at + 500; p++) {
    if (p + 4 + n * 8 > b.length) return null;
    if (view.getUint32(p, true) !== n) continue;
    const values = Array.from({ length: n }, (_, i) => view.getFloat64(p + 4 + i * 8, true));
    if (values.every((v) => v >= 0 && v < 1e6)) return values.some((v) => v > 0) ? values : null;
  }
  return null;
}

/* ---------- поле и территория ---------- */

interface Floor extends Rect {
  z: number;
}

function readFloors(b: Uint8Array, objects: RecordInfo[]): Floor[] {
  // Основание сцены — любая поверхность-тело: газон, пол помещения, проезжая часть.
  const out: Floor[] = [];
  for (const o of objects) {
    if (o.name !== 'CPersistAcisBody') continue;
    const points = acisPoints(b, o.data).filter((p) => p[2] > -0.5);
    const levels = new Set(points.map((p) => round2(p[2])));
    for (const z of levels) {
      const { lo, hi } = extent(points.filter((p) => round2(p[2]) === z));
      if (hi[0]! - lo[0]! < 2 || hi[1]! - lo[1]! < 2) continue;
      out.push({
        z,
        cx: tidyNumber((lo[0]! + hi[0]!) / 2),
        cy: tidyNumber((lo[1]! + hi[1]!) / 2),
        l: round2(hi[0]! - lo[0]!),
        w: round2(hi[1]! - lo[1]!),
      });
    }
  }
  return out;
}

const area = (r: Rect) => r.l * r.w;

/** Поле — это площадка, которая почти совпадает с одной из расчётных сеток. */
function pickPitch(floors: Floor[], grids: CalcGrid[], luminaires: Luminaire[]): Rect {
  const near = (a: Rect, b: Rect) =>
    Math.abs(a.l - b.l) < 0.03 * b.l && Math.abs(a.w - b.w) < 0.03 * b.w && Math.hypot(a.cx - b.cx, a.cy - b.cy) < 2;
  const match = floors.filter((f) => grids.some((g) => near(f, g.rect))).sort((a, b) => b.z - a.z)[0];
  if (match) return { cx: match.cx, cy: match.cy, l: match.l, w: match.w };
  const largest = [...grids].sort((a, b) => area(b.rect) - area(a.rect))[0];
  if (largest) return { ...largest.rect };
  if (floors[0]) return { cx: floors[0].cx, cy: floors[0].cy, l: floors[0].l, w: floors[0].w };
  const { lo, hi } = extent(luminaires.map((l) => l.aim));
  return { cx: (lo[0]! + hi[0]!) / 2, cy: (lo[1]! + hi[1]!) / 2, l: Math.max(20, hi[0]! - lo[0]!), w: Math.max(10, hi[1]! - lo[1]!) };
}

function pickGround(floors: Floor[], pitch: Rect): Rect {
  const biggest = [...floors].sort((a, b) => area(b) - area(a))[0];
  if (biggest && area(biggest) > area(pitch) * 1.05) return { cx: biggest.cx, cy: biggest.cy, l: biggest.l, w: biggest.w };
  return { cx: pitch.cx, cy: pitch.cy, l: pitch.l + 10, w: pitch.w + 10 };
}

/** Коэффициент эксплуатации стоит прямо перед записью подключённой мебели сцены. */
function readMaintenance(view: DataView, objects: RecordInfo[]): number {
  const anchor = objects.find((o) => o.name === 'CFurnInOutdoorSceneConn');
  if (anchor) {
    const v = view.getFloat64(anchor.start - 9, true);
    if (v >= 0.3 && v <= 1) return Math.round(v * 1000) / 1000;
  }
  return 0.8;
}
