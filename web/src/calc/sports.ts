/**
 * Sports objects: the size of the area that is lit and the levels of EN 12193 classes III, II and I
 * for that sport. Each sport has its own row in the standard — a badminton court of class III asks
 * for 300 lx and U0 0,70, a hockey pitch of class II for 200 lx and U0 0,70, a football pitch for
 * 75/200/500 lx — so the figures travel with the sport instead of one football ladder for everything.
 * The edition your contract names wins.
 */
export interface Sport {
  id: string;
  name: string;
  /** Lit area, m. */
  length: number;
  width: number;
  /** Average maintained illuminance for classes III, II, I. */
  lx: [number, number, number];
  /** U0 = Eмин/Eср for classes III, II, I; EN 12193, Annex A. */
  u0?: [number, number, number];
  /** GR limit for classes III, II, I. */
  gr?: [number, number, number];
  /** Ra limit for classes III, II, I. */
  ra?: [number, number, number];
  note?: string;
}

/** The figures of a ball game that the standard gives the same way for most sports. */
const BALL = {
  u0: [0.5, 0.6, 0.7] as [number, number, number],
  gr: [55, 50, 50] as [number, number, number],
  ra: [20, 60, 60] as [number, number, number],
};

export const SPORTS: Sport[] = [
  { id: 'football', name: 'Футбол, 105 × 68', length: 105, width: 68, lx: [75, 200, 500], ...BALL },
  { id: 'futsal', name: 'Мини-футбол, 40 × 20', length: 40, width: 20, lx: [75, 200, 500], ...BALL },
  { id: 'handball', name: 'Гандбол, 40 × 20', length: 40, width: 20, lx: [200, 300, 500], ...BALL },
  { id: 'basketball', name: 'Баскетбол, 28 × 15', length: 28, width: 15, lx: [200, 300, 500], ...BALL },
  { id: 'volleyball', name: 'Волейбол, 18 × 9', length: 18, width: 9, lx: [200, 300, 500], ...BALL },
  // ITF: the doubles court is 23,77 × 10,97 m — the same numbers, not a rounded 23,8 × 11.
  { id: 'tennis', name: 'Теннис, 23,77 × 10,97', length: 23.77, width: 10.97, lx: [200, 300, 500], u0: [0.5, 0.7, 0.7], gr: [40, 40, 35], ra: [60, 80, 80] },
  // Badminton is the one sport whose class III holds U0 0,70 (EN 12193, Annex A): a shuttle is small
  // and fast, and a dark corner hides it.
  { id: 'badminton', name: 'Бадминтон, 13,4 × 6,1', length: 13.4, width: 6.1, lx: [300, 500, 750], u0: [0.7, 0.7, 0.7], gr: [55, 50, 50], ra: [60, 60, 60] },
  // Field hockey keeps U0 0,70 at class II (200 lx): the ball is white on a green turf and the
  // goal area is lit as strictly as the rest.
  { id: 'hockey', name: 'Хоккей на траве, 91,4 × 55', length: 91.4, width: 55, lx: [75, 200, 500], u0: [0.5, 0.7, 0.7], gr: [55, 50, 50], ra: [20, 60, 60] },
  { id: 'rugby', name: 'Регби, 100 × 70', length: 100, width: 70, lx: [75, 200, 500], ...BALL },
  { id: 'swimming', name: 'Бассейн, 50 × 25', length: 50, width: 25, lx: [200, 300, 500], ...BALL },
  {
    id: 'universal',
    name: 'Универсальная площадка, 40 × 20',
    length: 40,
    width: 20,
    lx: [75, 200, 500],
    ...BALL,
    note: 'Размеры и уровни — обычная практика для дворовой площадки; уточните по заданию.',
  },
];

export const sportById = (id?: string) => SPORTS.find((s) => s.id === id);

/** The name of the object by its sport, e.g. "Баскетбол, 28 × 15". */
export const sportName = (id?: string) => sportById(id)?.name;

/** Usual diameters of lighting masts around a pitch of this size, m. */
export const usualGap = (sport: Sport) => Math.max(4, Math.round(Math.max(sport.length, sport.width) * 0.06));

/** Class III, II or I of EN 12193 for a sport. */
export type SportClass = 3 | 2 | 1;
export const CLASSES: SportClass[] = [3, 2, 1];
export const classIndex = (cls: SportClass) => 3 - cls;

/** The figures of one class of one sport: what the norm asks and where it comes from. */
export function sportClassFigures(sport: Sport, cls: SportClass) {
  const i = classIndex(cls);
  return {
    avg: sport.lx[i],
    u0: sport.u0?.[i] ?? BALL.u0[i],
    gr: sport.gr?.[i] ?? BALL.gr[i],
    ra: sport.ra?.[i] ?? BALL.ra[i],
  };
}
