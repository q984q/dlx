/**
 * Ослеплённость в помещении — UGR по CIE 117 и EN 12464-1:
 *
 *   UGR = 8 · lg( 0,25/Lb · Σ L²·ω/p² )
 *
 * L — яркость светящей части светильника в сторону глаза (кд/м²), ω — телесный угол этой части
 * (ср), p — индекс положения Гута (в приближении Левина 1975), Lb — яркость фона: то, что вокруг
 * источника, а не он сам. Показатель считается для наблюдателя, стоящего у стены и смотрящего
 * внутрь помещения, глаз на 1,2 м; берётся худшее из пяти положений — так же, как это делает
 * табличный метод CIE 190.
 *
 * Чего здесь нет и почему: светильник считается одной светящейся площадкой (lumArea из файла),
 * а не набором пикселей — для равномерных растровых светильников это и есть обычный способ;
 * яркость фона берётся средней по стенам и потолку, а не по всей полусфере зрения. С DIALux
 * значения не сверялись: в файлах .dlx UGR не сохраняется, сверять не с чем.
 */
import type { Project, Room, Vec3 } from '../model';
import { intensityTowards, toSource, type Source } from './illuminance';
import { roomLight, type RoomLight } from './indoor';

const DEG = 180 / Math.PI;

/** Глаз наблюдателя над полом, м (EN 12464-1, сидя за столом). */
export const EYE_HEIGHT = 1.2;
/** Расстояние от стены до наблюдателя, м: табличный метод CIE 190. */
export const OBSERVER_INSET = 0.6;

/** Ниже и выше этих телесных углов формула CIE 117 не действует: источник слишком точечный или огромный. */
const OMEGA_MIN = 3e-4;
const OMEGA_MAX = 0.1;

export interface UgrSpot {
  /** Где стоит наблюдатель, м. */
  at: [number, number];
  /** Куда смотрит, градусы от +X. */
  view: number;
  ugr: number;
}

export interface UgrSurvey {
  /** Худшее значение, округлённое как его печатают. */
  max: number;
  /** Где это худшее получилось. */
  at: [number, number];
  view: number;
  /** Яркость фона, кд/м², — по ней видно, почему значение вышло таким. */
  background: number;
  /** Сколько светильников попало в поле зрения в худшем положении. */
  sources: number;
}

/**
 * Индекс положения Гута по Левину: h — угол вбок от линии взгляда, v — вверх от неё, градусы.
 * Чем ближе источник к линии взгляда, тем меньше p и тем сильнее он слепит.
 */
export function positionIndex(h: number, v: number): number {
  const a = Math.abs(Math.atan2(h, v)) * DEG;
  const b = Math.hypot(h, v);
  return Math.exp(
    (35.2 - 0.31889 * a - 1.22 * Math.exp((-2 * a) / 9)) * 1e-3 * b +
      (21 + 0.26667 * a - 0.002963 * a * a) * 1e-5 * b * b,
  );
}

const luminance = (lux: number, rho: number) => (Math.max(0, lux) * rho) / Math.PI;

/** Яркость фона: средняя по стенам и потолку — то, на чём виден светильник. */
export function backgroundLuminance(room: Room, light: RoomLight): number {
  const walls = luminance(light.walls + light.indirect, room.walls);
  const parts = [walls];
  // У двора без верха потолка нет: фон — одни стены.
  if (!room.open) parts.push(luminance(light.ceiling + light.indirect, room.ceiling));
  return Math.max(0.5, parts.reduce((s, v) => s + v, 0) / parts.length);
}

/** UGR из одного положения: глаз в `eye`, взгляд по азимуту `view` градусов от +X. */
export function ugrAt(
  project: Project,
  room: Room,
  light: RoomLight,
  eye: Vec3,
  view: number,
): { ugr: number; sources: number } | null {
  const types = new Map(project.types.map((t) => [t.id, t]));
  const dir: Vec3 = [Math.cos(view / DEG), Math.sin(view / DEG), 0];
  const right: Vec3 = [-dir[1], dir[0], 0];
  const lb = backgroundLuminance(room, light);
  let sum = 0;
  let count = 0;
  for (const lum of project.lums) {
    const type = types.get(lum.typeId);
    if (!type) continue;
    const [a, b] = type.lumArea;
    const area = a * b;
    if (!(area > 0)) continue;
    const source = toSource(lum, type);
    // Вектор от глаза к светильнику: он же — направление взгляда на источник.
    const w: Vec3 = [source.x - eye[0], source.y - eye[1], source.z - eye[2]];
    const d = Math.hypot(w[0], w[1], w[2]);
    if (d < 0.3) continue;
    const u: Vec3 = [w[0] / d, w[1] / d, w[2] / d];
    // Светящаяся часть смотрит вдоль луча, то есть против локальной оси Z светильника.
    const axis: Vec3 = [-lum.rot[2][0], -lum.rot[2][1], -lum.rot[2][2]];
    const cos = -(u[0] * axis[0] + u[1] * axis[1] + u[2] * axis[2]);
    if (cos <= 0.05) continue;
    const omega = (area * cos) / (d * d);
    if (omega < OMEGA_MIN || omega > OMEGA_MAX) continue;
    const forward = u[0] * dir[0] + u[1] * dir[1];
    if (forward <= 0) continue;
    const h = Math.atan2(u[0] * right[0] + u[1] * right[1], forward) * DEG;
    const v = Math.atan2(u[2], Math.hypot(u[0], u[1])) * DEG;
    const intensity = intensityTowards(source as Source, -u[0], -u[1], -u[2]);
    if (intensity <= 0) continue;
    const L = intensity / (area * cos);
    const p = positionIndex(h, v);
    sum += (L * L * omega) / (p * p);
    count++;
  }
  if (!count) return null;
  return { ugr: 8 * Math.log10((0.25 / lb) * sum), sources: count };
}

/** UGR в пяти положениях наблюдателя: у каждой стены лицом внутрь и в центре вдоль осей. */
export function ugrSurvey(project: Project, room: Room = project.room!): UgrSurvey | null {
  if (!room || !project.lums.length) return null;
  const light = roomLight(project, room);
  if (!light) return null;
  const [cx, cy] = room.center ?? [0, 0];
  const L = room.length;
  const W = room.width;
  const inset = Math.min(OBSERVER_INSET, Math.min(L, W) / 4);
  const spots: { at: [number, number]; view: number }[] = [
    // У длинных стен лицом к центру — так читается ряд светильников по всей длине.
    { at: [cx, cy - W / 2 + inset], view: 90 },
    { at: [cx, cy + W / 2 - inset], view: 270 },
    { at: [cx - L / 2 + inset, cy], view: 0 },
    { at: [cx + L / 2 - inset, cy], view: 180 },
    // И середина помещения вдоль каждой оси: худшее в помещении бывает и там.
    { at: [cx, cy], view: 0 },
    { at: [cx, cy], view: 90 },
  ];
  let best: (UgrSpot & { sources: number }) | null = null;
  for (const spot of spots) {
    const one = ugrAt(project, room, light, [spot.at[0], spot.at[1], EYE_HEIGHT], spot.view);
    if (!one) continue;
    if (!best || one.ugr > best.ugr) best = { at: spot.at, view: spot.view, ugr: one.ugr, sources: one.sources };
  }
  if (!best) return null;
  return {
    max: Math.round(best.ugr * 10) / 10,
    at: best.at,
    view: best.view,
    background: Math.round(backgroundLuminance(room, light) * 10) / 10,
    sources: best.sources,
  };
}

/** Слово для панели: где наблюдатель стоит, когда слепит сильнее всего. */
export function whereLooking(at: [number, number], room: Room): string {
  const [cx, cy] = room.center ?? [0, 0];
  const side = Math.abs(at[1] - cy) > Math.abs(at[0] - cx) ? (at[1] < cy ? 'у длинной стены' : 'у длинной стены напротив') : at[0] < cx ? 'у торцевой стены' : 'у торцевой стены напротив';
  const middle = Math.hypot(at[0] - cx, at[1] - cy) < 0.2;
  return middle ? 'в середине помещения' : side;
}

/** Цифра для карточки: значение, предел и запас. */
export function ugrVerdict(value: number | null | undefined, limit: number | undefined): { text: string; ok: boolean | null } {
  if (value === null || value === undefined) return { text: 'не считается', ok: null };
  if (limit === undefined) return { text: 'без предела', ok: null };
  return { text: `${value.toFixed(1).replace('.', ',')} при пределе ${limit}`, ok: value <= limit };
}
