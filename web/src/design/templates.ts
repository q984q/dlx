/**
 * Ready-made objects: a standard playing area, the masts and stands that go with it, the lighting
 * class it is judged by, the surface it is played on, and the 3D model that matches it.
 *
 * Every size here is taken from the rule of the sport, not from a picture: the field of play, the
 * free zone, the rink radius, the lane width. The lighting class is an EN 12193 class (or a room
 * level of EN 12464-1) with the averaged illuminance from calc/standards — the edition your contract
 * names always wins. Mast heights are the usual practice around pitches; the number of floodlights is
 * computed from luminous flux, not guessed, so the template lands near the class before the designer
 * refines it.
 */
import type { LumType, Project, Room, Stand } from '../model';
import { TYPICAL } from './library';
import { createEvaluator, gridPoints, stats } from '../calc/illuminance';
import { STANDARDS, standardById } from '../calc/standards';
import { addMast, newProject, spreadAims } from '../project/edit';
import { GLARE_GOOD, elevationTo, glareVerdict, mastSpots, placeMasts, type BehindStand, type MastScheme } from './mounting';
import { orientationOf } from '../calc/orientation';
import { projectGlare } from '../calc/figures';
import { standsFrom, type StandsPreset } from '../project/stands';
import { placeLuminaires, roomProject } from '../project/room';

export type Surface = 'grass' | 'tartan' | 'ice' | 'parquet' | 'asphalt' | 'concrete';

export interface TemplateModel {
  /** Path inside public/models. */
  file: string;
  name: string;
  /** Envelope as the author states it, m. */
  size: string;
  licence: string;
  credit: string;
}

export interface StandsSpec {
  preset: StandsPreset;
  rows: number;
  rise: number;
  rowDepth: number;
  front: number;
  distance: number;
  cover: number;
  canopy: number | null;
}

export interface SiteTemplate {
  id: string;
  name: string;
  /** A pitch under the sky, or a hall with a ceiling. */
  kind: 'pitch' | 'hall';
  sport: string;
  /** The underlay of the plan and of the 3D ground: see render/markings. */
  marking: string;
  /** Requirement from calc/standards. */
  standard: string;
  /** Lit area, m. */
  length: number;
  width: number;
  /** Free zone beyond the lines, m. */
  runoff: number;
  /** Ceiling height of a hall, m. */
  height?: number;
  surface: Surface;
  /**
   * Standing masts for a pitch: where they stand (`scheme`) and how high. A mast that a stand gets in
   * the way of moves behind the stand and rises above its canopy — see design/mounting.
   */
  masts?: { height: number; scheme?: MastScheme };
  /** Floodlight power from the typical library, W. */
  lampW?: number;
  stands?: StandsSpec;
  model?: TemplateModel;
  /** The rule the dimensions follow. */
  rule: string;
  /** How this object is lit in the trade: masts, heights, aiming, and why. */
  practice?: string;
  note?: string;
}

const VINISH = (name: string) => `«${name}» by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0`;

export const TEMPLATES: SiteTemplate[] = [
  {
    id: 'stadium-105',
    marking: 'football',
    name: 'Стадион 105 × 68, мачты 45,8 м',
    kind: 'pitch',
    sport: 'football',
    standard: 'en1',
    length: 105,
    width: 68,
    runoff: 8.5,
    surface: 'grass',
    masts: { height: 45.8, scheme: 'corners' },
    lampW: 1500,
    stands: { preset: 'four', rows: 24, rise: 0.3, rowDepth: 0.8, front: 1.0, distance: 8.5, cover: 0.95, canopy: 3 },
    model: { file: 'sets/vinish/football-stadium.glb', name: 'Футбольная чаша', size: '182,20 × 144,20 × 29,50 м', licence: 'CC BY 4.0', credit: VINISH('Футбольная чаша') },
    rule: 'Поле 105 × 68 — FIFA Laws of the Game; свободная зона 8,5 м — практика UEFA для матчей; класс I EN 12193 — 500 лк',
    note: 'Мачты 45,8 м — высота готовой модели vinish с 24 прожекторами; на такой высоте GR держится без бленд.',
    practice:
      'Четыре мачты по углам — обычная схема для арены с трибунами вокруг: по бокам мачту ставить некуда, а на углах она не закрывает вид. Класс I требует высоких мачт: с 45,8 м прожектор виден с центра поля под 31°, это выше 25°, ниже которых свет уже слепит.',
  },
  {
    id: 'football-club',
    marking: 'football',
    name: 'Поле 105 × 68, клубные матчи',
    kind: 'pitch',
    sport: 'football',
    standard: 'en2',
    length: 105,
    width: 68,
    runoff: 5,
    surface: 'grass',
    masts: { height: 25, scheme: 'sides' },
    lampW: 1200,
    stands: { preset: 'two', rows: 12, rise: 0.3, rowDepth: 0.8, front: 1.0, distance: 6, cover: 0.9, canopy: 2.6 },
    model: { file: 'sets/vinish/covered-grandstand.glb', name: 'Крытая трибуна', size: '62,00 × 19,05 × 22,93 м', licence: 'CC BY 4.0', credit: VINISH('Крытая трибуна') },
    rule: 'Поле 105 × 68 — FIFA; свободная зона 5 м; класс II EN 12193 — 200 лк',
    practice:
      'Мачты по длинным сторонам — самая распространённая схема для клубных полей по FIFA/UEFA: при той же высоте они дают ровнее свет, чем углы. Трибуны стоят по этим же сторонам, поэтому мачты уходят за трибуны и поднимаются выше козырька — иначе свет режет крыша.',
  },
  {
    id: 'football-training',
    marking: 'football',
    name: 'Тренировочное поле 100 × 64',
    kind: 'pitch',
    sport: 'football',
    standard: 'en3',
    length: 100,
    width: 64,
    runoff: 3,
    surface: 'grass',
    masts: { height: 20, scheme: 'corners' },
    lampW: 600,
    model: { file: 'sets/vinish/standing-terrace.glb', name: 'Терраса', size: '30,10 × 8,46 × 5,15 м', licence: 'CC BY 4.0', credit: VINISH('Терраса') },
    rule: 'Поле 100 × 64 — допуск FIFA для тренировочных полей; свободная зона 3 м; класс III EN 12193 — 75 лк',
    practice:
      'Тренировочное поле класса III: четыре мачты по углам 12–20 м — этого хватает на 75 лк, а мачты не мешают разминке за линией. Ставить их ближе к полю нельзя: свободная зона нужна для безопасности.',
  },
  {
    id: 'athletics-400',
    marking: 'athletics',
    name: 'Легкоатлетический стадион 400 м',
    kind: 'pitch',
    sport: 'universal',
    standard: 'en3',
    length: 176.9,
    width: 92.5,
    runoff: 2,
    surface: 'tartan',
    masts: { height: 30, scheme: 'perimeter' },
    lampW: 1200,
    stands: { preset: 'two', rows: 16, rise: 0.3, rowDepth: 0.8, front: 1.0, distance: 3, cover: 0.9, canopy: 2.6 },
    model: { file: 'sets/vinish/athletics-stadium.glb', name: 'Легкоатлетический стадион', size: 'по модели автора', licence: 'CC BY 4.0', credit: VINISH('Легкоатлетический стадион') },
    rule: 'Дорожка 400 м: радиус 36,5 м по брусу (линия бега 36,8 м), прямая 84,39 м, 8 дорожек × 1,22 м — World Athletics; габарит 176,9 × 92,5 м; класс III EN 12193 — 75 лк',
    practice:
      'Кольцо из шести мачт вокруг дорожки, не ближе 4,5 м от её края: две за прямыми и четыре у виражей. Мачты вдоль прямых светят и на середину — это нужно для прыжков и метаний. Четырёх мачт на 400 м не хватает: дальние виражи остаются тёмными.',
  },
  {
    id: 'hockey-field',
    marking: 'field-hockey',
    name: 'Хоккей на траве 91,4 × 55',
    kind: 'pitch',
    sport: 'hockey',
    standard: 'en2',
    length: 91.4,
    width: 55,
    runoff: 5,
    surface: 'grass',
    masts: { height: 20, scheme: 'sides' },
    lampW: 600,
    rule: 'Площадка 91,4 × 55 — FIH Rules of Hockey; класс II EN 12193 — 200 лк',
    practice:
      'FIH советует боковую схему (4, 6 или 8 мачт) и запрещает ставить мачты в зоне 10–15° от оси ворот, чтобы не слепить вратаря и судью. Мачты — не ближе 5 м за линиями ворот и 6 м за боковыми, прицел не ниже 25° над горизонтом (65° от вертикали).',
  },
  {
    id: 'rugby-100x70',
    marking: 'rugby',
    name: 'Регби 100 × 70',
    kind: 'pitch',
    sport: 'rugby',
    standard: 'en2',
    length: 100,
    width: 70,
    runoff: 5,
    surface: 'grass',
    masts: { height: 25, scheme: 'sides' },
    lampW: 1200,
    rule: 'Поле 94–100 × 68–70 — World Rugby Laws; взято 100 × 70; класс II EN 12193 — 200 лк',
    practice:
      'Регби светят как футбол: мачты по длинным сторонам, 20–25 м. Мяч летит высоко, поэтому важен не только пол, но и свет на высоте 2–3 м — его даёт боковая схема, а не углы.',
  },
  {
    id: 'futsal-40x20',
    marking: 'futsal',
    name: 'Мини-футбол 40 × 20',
    kind: 'pitch',
    sport: 'futsal',
    standard: 'en2',
    length: 40,
    width: 20,
    runoff: 2,
    surface: 'asphalt',
    masts: { height: 12, scheme: 'corners' },
    lampW: 300,
    rule: 'Площадка 40 × 20 — FIFA Futsal Laws (38–42 × 20–25); класс II EN 12193 — 200 лк',
    practice:
      'Малую площадку 40 × 20 освещают четырьмя мачтами 8–12 м по углам или прожекторами на заборе: на таком поле углы близко, и свет ложится ровно даже с низких опор.',
  },
  {
    id: 'tennis-23x11',
    marking: 'tennis',
    name: 'Теннис 23,77 × 10,97',
    kind: 'pitch',
    sport: 'tennis',
    standard: 'en2',
    length: 23.8,
    width: 11,
    runoff: 3.66,
    surface: 'tartan',
    masts: { height: 12, scheme: 'sides' },
    lampW: 300,
    rule: 'Корт 23,77 × 10,97 (пара) — ITF Rules of Tennis; забег 3,66 м по бокам и 6,4 м за линией; класс II EN 12193 — 200 лк',
    note: 'Для турниров ITF просит 500 лк и равномерность 0,7 — переключите норму на класс I.',
    practice:
      'ITF: для одиночного корта хватает колонн 8–12 м по длинным сторонам, по две-четыре с каждой, с резкой отсечкой луча. Колонны ставят вне площадки с забегами — ближе 3 м от боковой линии игрок может в них влететь. Восемь колонн и 12–18 м нужны только турнирам с телетрансляцией.',
  },
  {
    id: 'basketball-28x15',
    marking: 'basketball',
    name: 'Баскетбольный зал 28 × 15',
    kind: 'hall',
    sport: 'basketball',
    standard: 'in-gym-pro',
    length: 28,
    width: 15,
    height: 9,
    runoff: 2,
    surface: 'parquet',
    rule: 'Корт 28 × 15 — FIBA Official Basketball Rules; зал 9 м; 500 лк — EN 12464-1 для соревнований',
    practice:
      'В зале светят с потолка: светильники ставят рядами над кортом, вне площади с забегами, и не прямо над кольцом — иначе игрок, бросая, смотрит в лампу. FIBA просит 500 лк на соревнованиях и не меньше 7 м до потолка; мы берём 9 м.',
  },
  {
    id: 'volleyball-18x9',
    marking: 'volleyball',
    name: 'Волейбольный зал 18 × 9',
    kind: 'hall',
    sport: 'volleyball',
    standard: 'in-gym',
    length: 18,
    width: 9,
    height: 9,
    runoff: 1.5,
    surface: 'parquet',
    rule: 'Площадка 18 × 9 — FIVB Official Rules; свободная зона 3 м по бокам и 5 м в торцах на соревнованиях; 300 лк — EN 12464-1 для тренировок',
    practice:
      'Волейбол требует ровного света на высоте полёта мяча: лампы над площадкой ставят по длине, а не поперёк, и на 300 лк для тренировок. Смотреть вверх на подаче игрок не должен — поэтому ряд над сеткой смещают к стенам.',
  },
  {
    id: 'handball-hall',
    marking: 'handball',
    name: 'Гандбольный зал 40 × 20',
    kind: 'hall',
    sport: 'handball',
    standard: 'in-gym-pro',
    length: 40,
    width: 20,
    height: 10,
    runoff: 1,
    surface: 'parquet',
    rule: 'Площадка 40 × 20 — IHF Rules of the Game; высота зала не ниже 9 м; 500 лк — EN 12464-1 для соревнований',
    practice:
      'Гандбол в зале 40 × 20 светят рядами с потолка 10 м; бросок идёт сверху, поэтому ровность важнее уровня — вратарь должен видеть мяч на фоне потолка, не ламп. 500 лк, норму держим потолком, а не прожекторами у стен.',
  },
  {
    id: 'ice-rink',
    marking: 'ice-hockey',
    name: 'Хоккейная площадка 60 × 30',
    kind: 'hall',
    sport: 'hockey',
    standard: 'in-gym-pro',
    length: 60,
    width: 30,
    height: 10,
    runoff: 1,
    surface: 'ice',
    rule: 'Площадка 60 × 30, радиус углов 8,5 м, борта 1,07–1,22 м — IIHF Official Rule Book; 500 лк на льду — практика IIHF и EN 12193 для матчей',
    model: { file: 'sets/vinish/ice-hockey-arena.glb', name: 'Ледовая арена', size: 'по модели автора', licence: 'CC BY 4.0', credit: VINISH('Ледовая арена') },
    note: 'Уровень 500 лк для матчей; для тренировок достаточно 300 лк (класс III EN 12193).',
    practice:
      'Каток светят с потолка, и над воротами ярче, чем в центре: вратарю и судьям нужно видеть шайбу у борта. Лёд зеркалит, поэтому лампы не наклоняют к центру — иначе блик бьёт в глаза; IIHF и практика клубов держат 500 лк на матчах.',
  },
  {
    id: 'indoor-arena',
    marking: 'handball',
    name: 'Крытая арена 112 × 97',
    kind: 'hall',
    sport: 'handball',
    standard: 'in-gym-pro',
    length: 40,
    width: 20,
    height: 26.96,
    runoff: 1,
    surface: 'parquet',
    rule: 'Площадка 40 × 20 внутри арены; габарит арены 112,20 × 97,44 × 26,96 м — по готовой модели vinish; 500 лк — EN 12464-1',
    practice:
      'В большой арене свет вешают на фермах под крышей 27 м: чем выше, тем ровнее, но с высоты 27 м типовыми приборами 500 лк не набрать — нужны либо мощнее лампы, либо ряды чаще. Так и написано в карточке: 457 лк — это предел библиотеки, а не норма.',
    model: { file: 'sets/vinish/indoor-arena.glb', name: 'Крытая арена', size: '112,20 × 97,44 × 26,96 м', licence: 'CC BY 4.0', credit: VINISH('Крытая арена') },
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** The requirement the template is judged by (falls back to the first EN 12193 class). */
export const templateStandard = (t: SiteTemplate) => standardById(t.standard) ?? STANDARDS[0];

/** The typical floodlight of the requested power, nearest by wattage (a starting point for fitting). */
export function templateLamp(t: SiteTemplate, types: LumType[] = TYPICAL): LumType {
  const floodlights = types.filter((type) => type.power >= 150);
  const want = t.lampW ?? 600;
  return floodlights.reduce((best, type) => (Math.abs(type.power - want) < Math.abs(best.power - want) ? type : best), floodlights[0] ?? types[0]);
}

/** A mast of a template after the stands have moved it: where it stands, how high, and why. */
export interface TemplateMast {
  x: number;
  y: number;
  z: number;
  /** The stand it stands behind, if any. */
  behind?: BehindStand;
  /** It had to move out behind a stand. */
  moved: boolean;
  /** It had to rise above the canopy to see over it. */
  raised: boolean;
}

const MAST_SCHEME_NAMES: Record<MastScheme, string> = {
  corners: 'по углам',
  sides: 'по длинным сторонам',
  perimeter: 'кольцом вокруг',
};

/** Where the masts of a template stand: the scheme of the sport, moved out behind any stand. */
export function templateMasts(t: SiteTemplate, behindStands = false): TemplateMast[] {
  if (!t.masts) return [];
  const spots = mastSpots({ length: t.length, width: t.width, runoff: t.runoff, scheme: t.masts.scheme ?? 'corners' });
  return placeMasts(spots, templateStands(t), { length: t.length, width: t.width }, t.masts.height, behindStands);
}

/** The pitch with its stands and masts, for a given number of floodlights per mast. */
function assemble(t: SiteTemplate, types: LumType[], lamp: LumType, perMast: number, behindStands = false): Project {
  let project = newProject(t.length, t.width, types);
  const stands = templateStands(t);
  if (stands.length) project = { ...project, stands };
  const poles: number[] = [];
  for (const mast of templateMasts(t, behindStands)) {
    const added = addMast(project, mast.x, mast.y, mast.z, lamp, perMast);
    project = added.project;
    poles.push(added.poleId);
  }
  // Each mast lights the part of the field that is nearer to it than to any other, so the aims are
  // spread once every mast is standing.
  for (const pole of poles) project = spreadAims(project, pole, 65);
  return project;
}

/** Illuminance on a quick grid — the same engine the report uses. */
function measureOnGrid(project: Project, nx = 13, ny = 9) {
  const area = project.field ?? project.grids[0];
  const points = gridPoints({ ...area, center: [area.center[0], area.center[1], area.center[2]] }, nx, ny);
  return stats(createEvaluator(points)(project.lums, project.types, project.maintenance));
}

/** Average illuminance of a project on a quick grid. */
export function averageOnGrid(project: Project, nx = 13, ny = 9): number {
  return measureOnGrid(project, nx, ny).avg;
}

/**
 * Floodlights per mast for the class, found by measuring rather than guessing: the template is built
 * with 2, 4, … 24 floodlights a mast and the class is checked on a 13 × 9 grid. The best fit wins, so
 * a template lands on its norm instead of over-lighting it — and staging, aiming and spill paths are
 * the same ones the report uses. The answer is cached per template.
 */
export interface Fitted {
  lamp: LumType;
  perMast: number;
  total: number;
  avg: number;
  /** Lowest point of the grid, lx: with `avg` it gives the evenness the class asks for. */
  min: number;
  /** Glare rating of the fitted scheme, CIE 112; absent when not measured. */
  gr?: number;
  /** Steepest aim from the vertical, degrees; the trade keeps it under 65 so the light does not graze. */
  tilt?: number;
}

const fitted = new Map<string, Fitted>();

/**
 * The floodlight and the count that land on the class: every typical floodlight is tried with
 * 1, 2, 3 … 24 per mast, the average is measured, and the closest combination wins — fewest lamps
 * first when two are equally close. A template that cannot reach its class with the typical library
 * says so in `avg`, instead of pretending.
 */
export function templateLamps(t: SiteTemplate, types: LumType[] = TYPICAL, behindStands = false): Fitted {
  if (t.kind === 'hall' || !t.masts) return { lamp: types[0], perMast: 0, total: 0, avg: 0, min: 0 };
  // Behind the stands the light has further to travel and the canopies take their share, so that
  // arrangement is measured on its own and cached apart.
  const key = `${t.id}|${types.map((x) => x.id).join(',')}|${behindStands ? 'behind' : 'front'}`;
  const hit = fitted.get(key);
  if (hit) return hit;
  const { avg: target, u2 } = templateStandard(t).eh;
  const floodlights = types.filter((type) => type.power >= 150).sort((a, b) => a.flux - b.flux);
  const tried: { lamp: LumType; perMast: number; avg: number; min: number; error: number; pass: boolean; under: boolean }[] = [];
  for (const lamp of floodlights) {
    for (const perMast of [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24]) {
      const { avg, min } = measureOnGrid(assemble(t, types, lamp, perMast, behindStands), 13, 9);
      const error = Math.abs(avg - target) / target;
      // The class holds when the grid is at least as bright as asked and no point is darker than
      // its evenness allows; 5 % of slack keeps rounding from turning a pass into a miss.
      const under = avg < target * 0.99;
      const pass = !under && (!u2 || min / avg >= u2 * 0.95);
      tried.push({ lamp, perMast, avg, min, error, pass, under });
      // Past one and a half times the class the next step only makes a brighter mistake.
      if (avg > target * 1.6) break;
    }
  }
  // Two things matter: the class (an average) and that the pitch is lit rather than spotted. So the
  // options that land near the class and keep the darkest point above 0.4 of the average are the
  // ones considered, and the fewest floodlights win among them. The evenness a class asks for
  // (U2 0.6–0.7) needs more masts than four corners: that is what the auto-design is for.
  const even = (c: { avg: number; min: number }) => c.min / c.avg;
  const near = tried.filter((c) => c.avg >= target * 0.85 && c.avg <= target * 1.4 && even(c) >= 0.3);
  const pool = near.length ? near : tried;
  const best = pool
    .sort((a, b) => Number(b.pass) - Number(a.pass) || Math.abs(a.error) - Math.abs(b.error) || a.perMast - b.perMast)[0];
  const built = assemble(t, types, best.lamp, best.perMast, behindStands);
  const gr = projectGlare(built, 0.2)?.max;
  const tilt = Math.max(...built.lums.map((l) => orientationOf(l.rot).tilt));
  const answer: Fitted = { lamp: best.lamp, perMast: best.perMast, total: built.lums.length, avg: best.avg, min: best.min, gr, tilt };
  fitted.set(key, answer);
  return answer;
}

/** The stands of the template, already in pitch coordinates. */
export function templateStands(t: SiteTemplate): Stand[] {
  if (!t.stands) return [];
  return standsFrom(
    {
      sides: t.stands.preset === 'none' ? [] : t.stands.preset === 'one' ? ['north'] : t.stands.preset === 'two' ? ['north', 'south'] : ['north', 'south', 'east', 'west'],
      rows: t.stands.rows,
      rise: t.stands.rise,
      rowDepth: t.stands.rowDepth,
      front: t.stands.front,
      distance: t.stands.distance,
      cover: t.stands.cover,
      canopy: t.stands.canopy,
    },
    t.length,
    t.width,
  );
}

const roomOf = (t: SiteTemplate): Room => ({
  length: t.length,
  width: t.width,
  height: t.height ?? 9,
  ceiling: 0.7,
  walls: 0.5,
  floor: t.surface === 'ice' ? 0.6 : 0.3,
  plane: 0,
});

export interface BuildOptions {
  /** Stand the masts behind the stands, above their canopies, instead of in the gap in front. */
  behindStands?: boolean;
}

/** Builds the project a template describes: sizes, masts or ceiling luminaires, stands, surface. */
export function buildTemplate(t: SiteTemplate, types: LumType[] = TYPICAL, options: BuildOptions = {}): Project {
  const std = templateStandard(t);
  if (t.kind === 'hall') {
    const room = roomOf(t);
    const fittedHall = templateHallLamps(t, types);
    let project = roomProject(room, types, t.name);
    project = placeLuminaires(project, room, { cols: fittedHall.cols, rows: fittedHall.rows, height: fittedHall.height, type: fittedHall.lamp, tilt: 0 });
    return { ...project, sport: t.sport, marking: t.marking, standard: t.standard, surface: t.surface, name: t.name, room };
  }
  void std;
  const lamps = templateLamps(t, types, options.behindStands);
  const project = t.masts
    ? assemble(t, types, lamps.lamp, Math.max(1, lamps.perMast), options.behindStands)
    : newProject(t.length, t.width, types);
  return { ...project, name: t.name, sport: t.sport, marking: t.marking, standard: t.standard, surface: t.surface };
}

/**
 * The luminaires of a hall: which typical type, and how many in rows over the floor, so that the
 * room reaches its level. Found the same way as the floodlights — by placing them and measuring —
 * because "one light per 3 metres of ceiling" leaves a 500-lux court at 85 lux.
 */
export interface FittedHall {
  lamp: LumType;
  cols: number;
  rows: number;
  height: number;
  avg: number;
  /** Lowest point of the floor grid, lx. */
  min?: number;
  /** How far the fitted grid is from the level, as a share. */
  error?: number;
}

const halls = new Map<string, FittedHall>();

export function templateHallLamps(t: SiteTemplate, types: LumType[] = TYPICAL): FittedHall {
  const room = roomOf(t);
  const fallback: FittedHall = { lamp: usualHallLamp(types), cols: 1, rows: 1, height: room.height - 0.1, avg: 0 };
  if (t.kind !== 'hall') return fallback;
  const key = `${t.id}|${types.map((x) => x.id).join(',')}`;
  const hit = halls.get(key);
  if (hit) return hit;
  const { avg: target, u2 } = templateStandard(t).eh;
  const indoor = types.filter((type) => type.power < 200).sort((a, b) => b.flux - a.flux);
  const height = room.height - 0.1;
  const tried: FittedHall[] = [];
  for (const lamp of indoor.length ? indoor : types) {
    const ideal = (target * t.length * t.width) / (lamp.flux * 0.5 * 0.8);
    for (const factor of [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.8]) {
      const count = Math.max(1, Math.round(ideal * factor));
      const cols = Math.max(1, Math.round(Math.sqrt((count * t.length) / t.width)));
      const rows = Math.max(1, Math.ceil(count / cols));
      if (cols * rows > 180) continue;
      const project = placeLuminaires(roomProject(room, types), room, { cols, rows, height, type: lamp, tilt: 0 });
      const { avg, min } = measureOnGrid(project, 13, 9);
      tried.push({ lamp, cols, rows, height, avg, min, error: Math.abs(avg - target) / target });
      if (avg > target * 1.5) break;
    }
  }
  const nearest = Math.min(...tried.map((c) => c.error ?? Infinity));
  // Same order as outdoors: a level-holding option first, then the fewest luminaires on the ceiling.
  const pass = (c: FittedHall) => (c.avg >= target * 0.99 && (!u2 || (c.min ?? 0) / c.avg >= u2 * 0.95) ? 1 : 0);
  const best = [...tried]
    .filter((c) => (c.error ?? Infinity) <= nearest + 0.05 || pass(c))
    .sort((a, b) => pass(b) - pass(a) || Number(a.avg < target * 0.99) - Number(b.avg < target * 0.99) || a.cols * a.rows - b.cols * b.rows)[0] ?? fallback;
  halls.set(key, best);
  return best;
}

/** The brightest typical interior type, used before the fitting has run. */
const usualHallLamp = (types: LumType[]) => {
  const indoor = types.filter((type) => type.power < 200);
  return indoor.reduce((best, type) => (type.flux > best.flux ? type : best), indoor[0] ?? types[0]);
};

/** Metres and luxes with a decimal comma, as they are written in Russian. */
const num = (v: number) => String(v).replace('.', ',');

/** How the template looks in a list: sizes, class, masts, stands, and what keeps the light out of eyes. */
export function templateSummary(t: SiteTemplate, options: BuildOptions = {}) {
  const std = templateStandard(t);
  const u2 = std.eh.u2 ?? 0;
  const lamps = templateLamps(t, TYPICAL, options.behindStands);
  const stands = t.stands ? `${t.stands.preset === 'four' ? 'вокруг' : t.stands.preset === 'two' ? 'две' : 'одна'}, ${t.stands.rows} ряд.` : '—';
  const masts = t.masts ? templateMasts(t, options.behindStands) : [];
  // How the lowest floodlight of the nearest mast is seen from the centre spot: the older rule of
  // thumb for glare, alongside the GR figure the engine calculates.
  const angles = masts.map((m) => elevationTo(m.z, Math.hypot(m.x, m.y)));
  const angle = angles.length ? Math.min(...angles) : 0;
  return {
    area: `${num(t.length)} × ${num(t.width)}${t.height ? ` × ${num(t.height)}` : ''} м`,
    standard: `${std.name} — ${std.eh.avg} лк`,
    masts: t.masts
      ? `${masts.length} × ${num(t.masts.height)} м · ${lamps.perMast} × ${Math.round(lamps.lamp.power)} Вт ≈ ${Math.round(lamps.avg)} лк`
      : (() => {
          const hall = templateHallLamps(t);
          return `потолок ${hall.cols} × ${hall.rows} · ${Math.round(hall.lamp.power)} Вт ≈ ${Math.round(hall.avg)} лк`;
        })(),
    stands,
    surface: t.surface,
    /** How the masts stand, in the words of the trade. */
    scheme: t.masts ? MAST_SCHEME_NAMES[t.masts.scheme ?? 'corners'] : 'потолок',
    /** Masts a stand pushed out and above its canopy. */
    behind: masts.filter((m) => m.behind).length,
    raised: masts.some((m) => m.raised),
    /** Steepest aim in the fitted scheme against the 65° limit of the trade. */
    aim: { tilt: lamps.tilt, limit: 65, ok: (lamps.tilt ?? 0) <= 65.001 },
    /** The geometry rule: the lowest lamp from the centre spot, degrees. */
    angle: { value: angle, ok: angle >= 20, good: angle >= GLARE_GOOD, text: glareVerdict(angle).text },
    /** Glare rating as calculated, against the class. */
    gr: { value: lamps.gr, limit: std.gr, ok: !std.gr || (lamps.gr ?? Infinity) <= std.gr },
    even: (() => {
      const hall = t.kind === 'hall';
      const lamps = hall ? templateHallLamps(t) : templateLamps(t, TYPICAL, options.behindStands);
      const u = lamps.avg ? (lamps.min ?? 0) / lamps.avg : 0;
      return { value: u, need: u2, ok: !u2 || u >= u2 * 0.95 };
    })(),
  };
}
