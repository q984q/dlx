/**
 * Illuminance requirements for football pitches (maintained values). U1 = Emin/Emax,
 * U2 = Emin/Eavg (U0 in EN 12193). Sources: KFF stadium regulation (October 2022, article 17),
 * EN 12193, UEFA Stadium Lighting Guide 2023. Check the edition your contract cites.
 */
import type { CustomNorm } from '../model';

export interface Requirement {
  avg: number;
  min?: number;
  u1?: number;
  u2?: number;
}

export interface Standard {
  id: string;
  group: string;
  name: string;
  about: string;
  eh: Requirement;
  /** On each of four vertical planes 1.5 m above the grass. */
  ev?: Requirement;
  /** Highest glare rating. */
  gr: number;
  /** Highest UGR indoors (EN 12464-1); GR and UGR are different scales and never replace each other. */
  ugr?: number;
  /** Lowest colour rendering index; lamp data, not calculated. */
  ra: number;
  /** Rooms are checked by illuminance and evenness only: GR is not a room figure. */
  indoor?: boolean;
  /** Where some of the figures come from, when not from the named document. */
  note?: string;
}

const EN = 'EN 12193: любительские и тренировочные поля';
const KFF = 'Казахстан: регламент КФФ';
const UEFA = 'УЕФА: матчи с трансляцией';
const BORROWED = 'GR и Ra регламент КФФ не задаёт — взяты ориентиры УЕФА.';

const ROOMS = 'Помещения: EN 12464-1 / СП 52.13330';

/**
 * A school yard in Kazakhstan. The building codes of the country leave sports facilities out
 * (СН РК 2.04-02-2011 and СП РК 2.04-104-2012 say so in their scope), so the pitch itself is
 * judged by EN 12193 / СП 440.1325800.2018 — for mini-football class III is 200 lx — while the
 * sanitary rules for schools set only the lighting of the territory around the buildings.
 */
const SCHOOL = 'Казахстан: школа, двор';

export const STANDARDS: Standard[] = [
  { id: 'en3', group: EN, name: 'EN 12193, класс III', about: 'тренировки, школы, дворовые поля', eh: { avg: 75, u2: 0.5 }, gr: 55, ra: 20 },
  { id: 'en2', group: EN, name: 'EN 12193, класс II', about: 'клубные матчи, региональные турниры', eh: { avg: 200, u2: 0.6 }, gr: 50, ra: 60 },
  { id: 'en1', group: EN, name: 'EN 12193, класс I', about: 'соревнования высокого уровня', eh: { avg: 500, u2: 0.7 }, gr: 50, ra: 60 },
  // Tennis is judged by its own row of the same standard: the classes of a court are 200, 300 and
  // 500 lx (СП 440.1325800.2023 repeats the EN 12193 figures), not the football ladder 75/200/500.
  {
    id: 'en3-tennis', group: EN, name: 'EN 12193, класс III — теннис', about: 'тренировки и любительская игра на корте',
    eh: { avg: 200, u2: 0.5 }, gr: 40, ra: 60,
    note: 'Теннис: классы 200/300/500 лк (СП 440.1325800.2023 повторяет EN 12193). Равномерность U0 ≥ 0,5 для класса III и ≥ 0,7 для II и I; GR ≤ 40 (у класса I — 35); Ra ≥ 80 для светодиодов.',
  },
  {
    id: 'en2-tennis', group: EN, name: 'EN 12193, класс II — теннис', about: 'клубные и региональные соревнования',
    eh: { avg: 300, u2: 0.7 }, gr: 40, ra: 80,
    note: 'Схема класса II — шесть опор по 4 прожектора вдоль длинных сторон; над кортом и над зонами подачи шириной 3 м приборов быть не должно.',
  },
  {
    id: 'en1-tennis', group: EN, name: 'EN 12193, класс I — теннис', about: 'турниры национального уровня',
    eh: { avg: 500, u2: 0.7 }, gr: 35, ra: 80,
    note: 'Класс I: 500 лк на открытом корте (750 лк в закрытом), U0 ≥ 0,7, GR ≤ 35, опоры 10–14 м.',
  },
  {
    id: 'kz-school', group: SCHOOL, name: 'Школьная площадка, мини-футбол — 200 лк', about: 'уроки физкультуры, секции; класс III по СП 440.1325800 / EN 12193',
    eh: { avg: 200, u2: 0.5 }, gr: 55, ra: 20,
    note: 'Спортивные сооружения выведены из области действия СН РК 2.04-02-2011 и СП РК 2.04-104-2012; уровень взят из СП 440.1325800.2018, класс III (мини-футбол 200 лк), как принято для школьных площадок. Для соревнований школ — 500 лк (класс II).',
  },
  {
    id: 'kz-school500', group: SCHOOL, name: 'Школьная площадка, соревнования — 500 лк', about: 'районные и городские соревнования школьников; класс II',
    eh: { avg: 500, u2: 0.6 }, gr: 50, ra: 60,
    note: 'СП 440.1325800.2018, класс II (мини-футбол 500 лк).',
  },
  {
    id: 'kz-yard', group: SCHOOL, name: 'Территория школы — 20 лк', about: 'проходы и площадки по санитарным правилам РК, без спортивных задач',
    eh: { avg: 20, u2: 0.25 }, gr: 60, ra: 20,
    note: 'Санитарные правила РК для объектов образования: на территории вечером не менее 10 лк при лампах накаливания и 20 лк при газоразрядных (светодиодных) — это освещение территории, а не спортивной площадки.',
  },
  // Rooms. The figures are the usual task levels and UGR limits of EN 12464-1 (СП 52.13330 agrees
  // with them); evenness is set at the practice level for the task. UGR is the room glare scale:
  // office 19, drawing office 16, classroom 19, corridor 25, warehouse 25, workshop 22,
  // shop 22, sports hall 22, pool 22, medical 19.
  { id: 'in-office', group: ROOMS, name: 'Офис, 300 лк', about: 'работа с бумагами и экраном', eh: { avg: 300, u2: 0.6 }, gr: 0, ugr: 19, ra: 80, indoor: true },
  { id: 'in-draw', group: ROOMS, name: 'Чертёжный зал, 500 лк', about: 'чертежи, мелкая работа', eh: { avg: 500, u2: 0.6 }, gr: 0, ugr: 16, ra: 80, indoor: true },
  { id: 'in-class', group: ROOMS, name: 'Класс, 300 лк', about: 'школа, аудитория', eh: { avg: 300, u2: 0.6 }, gr: 0, ugr: 19, ra: 80, indoor: true },
  { id: 'in-hall', group: ROOMS, name: 'Коридор, 100 лк', about: 'проходы, лестницы', eh: { avg: 100, u2: 0.4 }, gr: 0, ugr: 25, ra: 40, indoor: true },
  { id: 'in-warehouse', group: ROOMS, name: 'Склад, 150 лк', about: 'хранение, погрузка', eh: { avg: 150, u2: 0.4 }, gr: 0, ugr: 25, ra: 60, indoor: true },
  { id: 'in-workshop', group: ROOMS, name: 'Производство, 300 лк', about: 'станки, сборка', eh: { avg: 300, u2: 0.6 }, gr: 0, ugr: 22, ra: 80, indoor: true },
  { id: 'in-shop', group: ROOMS, name: 'Торговый зал, 300 лк', about: 'витрины, касса', eh: { avg: 300, u2: 0.6 }, gr: 0, ugr: 22, ra: 80, indoor: true },
  { id: 'in-gym', group: ROOMS, name: 'Спортзал, 300 лк', about: 'тренировки в зале', eh: { avg: 300, u2: 0.5 }, gr: 0, ugr: 22, ra: 80, indoor: true },
  { id: 'in-gym-pro', group: ROOMS, name: 'Спортзал, соревнования, 500 лк', about: 'матчи в закрытом зале', eh: { avg: 500, u2: 0.6 }, gr: 0, ugr: 22, ra: 80, indoor: true },
  { id: 'in-pool', group: ROOMS, name: 'Бассейн, 300 лк', about: 'ванна и дорожки', eh: { avg: 300, u2: 0.5 }, gr: 0, ugr: 22, ra: 80, indoor: true },
  { id: 'in-med', group: ROOMS, name: 'Медкабинет, 500 лк', about: 'осмотр, процедуры', eh: { avg: 500, u2: 0.6 }, gr: 0, ugr: 19, ra: 90, indoor: true },
  {
    id: 'kff2', group: KFF, name: 'КФФ, категория 2', about: 'молодёжные команды ПЛ, первой и второй лиг',
    eh: { avg: 800, u1: 0.4, u2: 0.5 }, ev: { avg: 350, u1: 0.35, u2: 0.45 }, gr: 50, ra: 65, note: BORROWED,
  },
  {
    id: 'kff3', group: KFF, name: 'КФФ, категория 3', about: 'первая лига, женский чемпионат',
    eh: { avg: 1200, u1: 0.4, u2: 0.6 }, ev: { avg: 750, u1: 0.4, u2: 0.45 }, gr: 50, ra: 70, note: BORROWED,
  },
  {
    id: 'kff45', group: KFF, name: 'КФФ, категории 4–5', about: 'Премьер-лига, сборные, еврокубки',
    eh: { avg: 1400, u1: 0.5, u2: 0.7 }, ev: { avg: 1200, u1: 0.4, u2: 0.5 }, gr: 50, ra: 80, note: BORROWED,
  },
  {
    id: 'uefaD', group: UEFA, name: 'УЕФА, уровень D', about: 'трансляция начального уровня',
    eh: { avg: 800, u1: 0.4, u2: 0.6 }, ev: { avg: 350, min: 200 }, gr: 50, ra: 65,
  },
  {
    id: 'uefaC', group: UEFA, name: 'УЕФА, уровень C', about: 'телетрансляция',
    eh: { avg: 1200, u1: 0.4, u2: 0.6 }, ev: { avg: 700, min: 350, u1: 0.35, u2: 0.45 }, gr: 50, ra: 70,
  },
  {
    id: 'uefaB', group: UEFA, name: 'УЕФА, уровень B', about: 'еврокубки',
    eh: { avg: 1400, u1: 0.5, u2: 0.7 }, ev: { avg: 1000, min: 600, u1: 0.4, u2: 0.5 }, gr: 50, ra: 80,
  },
  {
    id: 'uefaA', group: UEFA, name: 'УЕФА, уровень A', about: 'финальные стадии еврокубков',
    eh: { avg: 1500, u1: 0.5, u2: 0.7 }, ev: { avg: 1250, min: 700, u1: 0.4, u2: 0.5 }, gr: 50, ra: 80,
  },
];

export const standardById = (id: string | undefined) => STANDARDS.find((s) => s.id === id);

export const CUSTOM_ID = 'custom';
export const DEFAULT_CUSTOM: CustomNorm = { avg: 300, u2: 0.6, gr: 55 };

/** A requirement made of the figures the user typed in. */
export function customStandard(custom: CustomNorm = DEFAULT_CUSTOM): Standard {
  const list = [
    custom.u2 !== undefined ? `мин/ср от ${custom.u2}` : '',
    custom.u1 !== undefined ? `мин/макс от ${custom.u1}` : '',
    custom.gr !== undefined ? `GR до ${custom.gr}` : '',
    custom.evAvg !== undefined ? `вертикальная от ${custom.evAvg} лк` : '',
  ].filter(Boolean);
  return {
    id: CUSTOM_ID,
    group: 'Свои значения',
    name: `Своя норма: Eср ≥ ${custom.avg} лк`,
    about: list.length ? list.join(', ') : 'только средняя освещённость',
    eh: { avg: custom.avg, u1: custom.u1, u2: custom.u2 },
    ev: custom.evAvg !== undefined ? { avg: custom.evAvg } : undefined,
    gr: custom.gr ?? 55,
    ra: 0,
    note: 'Свои значения: проверяются только те показатели, которые заданы.',
  };
}

/** The standard a project is judged by, custom figures included. */
/** A short list of the room norms, for the room panel. */
export const ROOM_STANDARDS = STANDARDS.filter((s) => s.indoor);

export const standardFor = (id: string | undefined, custom?: CustomNorm) =>
  id === CUSTOM_ID ? customStandard(custom) : standardById(id);
