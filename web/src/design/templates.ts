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
import { addMast, newProject } from '../project/edit';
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
  /** Standing masts for a pitch: always four, at the corners. */
  masts?: { height: number };
  /** Floodlight power from the typical library, W. */
  lampW?: number;
  stands?: StandsSpec;
  model?: TemplateModel;
  /** The rule the dimensions follow. */
  rule: string;
  note?: string;
}

const VINISH = (name: string) => `«${name}» by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0`;

export const TEMPLATES: SiteTemplate[] = [
  {
    id: 'stadium-105',
    name: 'Стадион 105 × 68, мачты 45,8 м',
    kind: 'pitch',
    sport: 'football',
    standard: 'en1',
    length: 105,
    width: 68,
    runoff: 8.5,
    surface: 'grass',
    masts: { height: 45.8 },
    lampW: 1500,
    stands: { preset: 'four', rows: 24, rise: 0.3, rowDepth: 0.8, front: 1.0, distance: 8.5, cover: 0.95, canopy: 3 },
    model: { file: 'sets/vinish/football-stadium.glb', name: 'Футбольная чаша', size: '182,20 × 144,20 × 29,50 м', licence: 'CC BY 4.0', credit: VINISH('Футбольная чаша') },
    rule: 'Поле 105 × 68 — FIFA Laws of the Game; свободная зона 8,5 м — практика UEFA для матчей; класс I EN 12193 — 500 лк',
    note: 'Мачты 45,8 м — высота готовой модели vinish с 24 прожекторами; на такой высоте GR держится без бленд.',
  },
  {
    id: 'football-club',
    name: 'Поле 105 × 68, клубные матчи',
    kind: 'pitch',
    sport: 'football',
    standard: 'en2',
    length: 105,
    width: 68,
    runoff: 5,
    surface: 'grass',
    masts: { height: 25 },
    lampW: 1200,
    stands: { preset: 'two', rows: 12, rise: 0.3, rowDepth: 0.8, front: 1.0, distance: 6, cover: 0.9, canopy: 2.6 },
    model: { file: 'sets/vinish/covered-grandstand.glb', name: 'Крытая трибуна', size: '62,00 × 19,05 × 22,93 м', licence: 'CC BY 4.0', credit: VINISH('Крытая трибуна') },
    rule: 'Поле 105 × 68 — FIFA; свободная зона 5 м; класс II EN 12193 — 200 лк',
  },
  {
    id: 'football-training',
    name: 'Тренировочное поле 100 × 64',
    kind: 'pitch',
    sport: 'football',
    standard: 'en3',
    length: 100,
    width: 64,
    runoff: 3,
    surface: 'grass',
    masts: { height: 20 },
    lampW: 600,
    model: { file: 'sets/vinish/standing-terrace.glb', name: 'Терраса', size: '30,10 × 8,46 × 5,15 м', licence: 'CC BY 4.0', credit: VINISH('Терраса') },
    rule: 'Поле 100 × 64 — допуск FIFA для тренировочных полей; свободная зона 3 м; класс III EN 12193 — 75 лк',
  },
  {
    id: 'athletics-400',
    name: 'Легкоатлетический стадион 400 м',
    kind: 'pitch',
    sport: 'universal',
    standard: 'en3',
    length: 176.9,
    width: 92.5,
    runoff: 2,
    surface: 'tartan',
    masts: { height: 30 },
    lampW: 1200,
    stands: { preset: 'two', rows: 16, rise: 0.3, rowDepth: 0.8, front: 1.0, distance: 3, cover: 0.9, canopy: 2.6 },
    model: { file: 'sets/vinish/athletics-stadium.glb', name: 'Легкоатлетический стадион', size: 'по модели автора', licence: 'CC BY 4.0', credit: VINISH('Легкоатлетический стадион') },
    rule: 'Дорожка 400 м: радиус 36,5 м по брусу (линия бега 36,8 м), прямая 84,39 м, 8 дорожек × 1,22 м — World Athletics; габарит 176,9 × 92,5 м; класс III EN 12193 — 75 лк',
  },
  {
    id: 'hockey-field',
    name: 'Хоккей на траве 91,4 × 55',
    kind: 'pitch',
    sport: 'hockey',
    standard: 'en2',
    length: 91.4,
    width: 55,
    runoff: 5,
    surface: 'grass',
    masts: { height: 20 },
    lampW: 600,
    rule: 'Площадка 91,4 × 55 — FIH Rules of Hockey; класс II EN 12193 — 200 лк',
  },
  {
    id: 'rugby-100x70',
    name: 'Регби 100 × 70',
    kind: 'pitch',
    sport: 'rugby',
    standard: 'en2',
    length: 100,
    width: 70,
    runoff: 5,
    surface: 'grass',
    masts: { height: 25 },
    lampW: 1200,
    rule: 'Поле 94–100 × 68–70 — World Rugby Laws; взято 100 × 70; класс II EN 12193 — 200 лк',
  },
  {
    id: 'futsal-40x20',
    name: 'Мини-футбол 40 × 20',
    kind: 'pitch',
    sport: 'futsal',
    standard: 'en2',
    length: 40,
    width: 20,
    runoff: 2,
    surface: 'asphalt',
    masts: { height: 12 },
    lampW: 300,
    rule: 'Площадка 40 × 20 — FIFA Futsal Laws (38–42 × 20–25); класс II EN 12193 — 200 лк',
  },
  {
    id: 'tennis-23x11',
    name: 'Теннис 23,77 × 10,97',
    kind: 'pitch',
    sport: 'tennis',
    standard: 'en2',
    length: 23.8,
    width: 11,
    runoff: 3.66,
    surface: 'tartan',
    masts: { height: 12 },
    lampW: 300,
    rule: 'Корт 23,77 × 10,97 (пара) — ITF Rules of Tennis; забег 3,66 м по бокам и 6,4 м за линией; класс II EN 12193 — 200 лк',
    note: 'Для турниров ITF просит 500 лк и равномерность 0,7 — переключите норму на класс I.',
  },
  {
    id: 'basketball-28x15',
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
  },
  {
    id: 'volleyball-18x9',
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
  },
  {
    id: 'handball-hall',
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
  },
  {
    id: 'ice-rink',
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
  },
  {
    id: 'indoor-arena',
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

/** The pitch with its stands and four masts, for a given number of floodlights per mast. */
function assemble(t: SiteTemplate, types: LumType[], lamp: LumType, perMast: number): Project {
  let project = newProject(t.length, t.width, types);
  const stands = templateStands(t);
  if (stands.length) project = { ...project, stands };
  const dx = t.length / 2 + t.runoff;
  const dy = t.width / 2 + t.runoff;
  for (const [x, y] of [
    [-dx, -dy],
    [dx, -dy],
    [dx, dy],
    [-dx, dy],
  ]) {
    project = addMast(project, x, y, t.masts!.height, lamp, perMast).project;
  }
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
}

const fitted = new Map<string, Fitted>();

/**
 * The floodlight and the count that land on the class: every typical floodlight is tried with
 * 1, 2, 3 … 24 per mast, the average is measured, and the closest combination wins — fewest lamps
 * first when two are equally close. A template that cannot reach its class with the typical library
 * says so in `avg`, instead of pretending.
 */
export function templateLamps(t: SiteTemplate, types: LumType[] = TYPICAL): Fitted {
  if (t.kind === 'hall' || !t.masts) return { lamp: types[0], perMast: 0, total: 0, avg: 0, min: 0 };
  const key = `${t.id}|${types.map((x) => x.id).join(',')}`;
  const hit = fitted.get(key);
  if (hit) return hit;
  const { avg: target, u2 } = templateStandard(t).eh;
  const floodlights = types.filter((type) => type.power >= 150).sort((a, b) => a.flux - b.flux);
  const tried: { lamp: LumType; perMast: number; avg: number; min: number; error: number; pass: boolean; under: boolean }[] = [];
  for (const lamp of floodlights) {
    for (const perMast of [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24]) {
      const { avg, min } = measureOnGrid(assemble(t, types, lamp, perMast), 13, 9);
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
  const answer: Fitted = { lamp: best.lamp, perMast: best.perMast, total: best.perMast * 4, avg: best.avg, min: best.min };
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

/** Builds the project a template describes: sizes, masts or ceiling luminaires, stands, surface. */
export function buildTemplate(t: SiteTemplate, types: LumType[] = TYPICAL): Project {
  const std = templateStandard(t);
  if (t.kind === 'hall') {
    const room = roomOf(t);
    const fittedHall = templateHallLamps(t, types);
    let project = roomProject(room, types, t.name);
    project = placeLuminaires(project, room, { cols: fittedHall.cols, rows: fittedHall.rows, height: fittedHall.height, type: fittedHall.lamp, tilt: 0 });
    return { ...project, sport: t.sport, standard: t.standard, surface: t.surface, name: t.name, room };
  }
  void std;
  const lamps = templateLamps(t, types);
  const project = t.masts ? assemble(t, types, lamps.lamp, Math.max(1, lamps.perMast)) : newProject(t.length, t.width, types);
  return { ...project, name: t.name, sport: t.sport, standard: t.standard, surface: t.surface };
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

/** How the template looks in a list: sizes, class, masts, stands. */
export function templateSummary(t: SiteTemplate) {
  const std = templateStandard(t);
  const u2 = std.eh.u2 ?? 0;
  const lamps = templateLamps(t);
  const stands = t.stands ? `${t.stands.preset === 'four' ? 'вокруг' : t.stands.preset === 'two' ? 'две' : 'одна'}, ${t.stands.rows} ряд.` : '—';
  return {
    area: `${num(t.length)} × ${num(t.width)}${t.height ? ` × ${num(t.height)}` : ''} м`,
    standard: `${std.name} — ${std.eh.avg} лк`,
    masts: t.masts
      ? `4 × ${num(t.masts.height)} м · ${lamps.perMast} × ${Math.round(lamps.lamp.power)} Вт ≈ ${Math.round(lamps.avg)} лк`
      : (() => {
          const hall = templateHallLamps(t);
          return `потолок ${hall.cols} × ${hall.rows} · ${Math.round(hall.lamp.power)} Вт ≈ ${Math.round(hall.avg)} лк`;
        })(),
    stands,
    surface: t.surface,
    /** Evenness on the norm grid against the one the class asks for. */
    even: (() => {
      const hall = t.kind === 'hall';
      const lamps = hall ? templateHallLamps(t) : templateLamps(t);
      const u = lamps.avg ? (lamps.min ?? 0) / lamps.avg : 0;
      return { value: u, need: u2, ok: !u2 || u >= u2 * 0.95 };
    })(),
  };
}
