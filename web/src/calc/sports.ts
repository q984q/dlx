/**
 * Sports objects: the size of the area that is lit and the usual maintained illuminance of
 * EN 12193 classes III, II and I for that sport. The figures are the common practice of the
 * standard; the edition your contract names wins. Class I is the highest.
 */
export interface Sport {
  id: string;
  name: string;
  /** Lit area, m. */
  length: number;
  width: number;
  /** Average maintained illuminance for classes III, II, I. */
  lx: [number, number, number];
  note?: string;
}

export const SPORTS: Sport[] = [
  { id: 'football', name: 'Футбол, 105 × 68', length: 105, width: 68, lx: [75, 200, 500] },
  { id: 'futsal', name: 'Мини-футбол, 40 × 20', length: 40, width: 20, lx: [75, 200, 500] },
  { id: 'handball', name: 'Гандбол, 40 × 20', length: 40, width: 20, lx: [200, 300, 500] },
  { id: 'basketball', name: 'Баскетбол, 28 × 15', length: 28, width: 15, lx: [200, 300, 500] },
  { id: 'volleyball', name: 'Волейбол, 18 × 9', length: 18, width: 9, lx: [200, 300, 500] },
  { id: 'tennis', name: 'Теннис, 23,8 × 11', length: 23.8, width: 11, lx: [200, 300, 500] },
  { id: 'badminton', name: 'Бадминтон, 13,4 × 6,1', length: 13.4, width: 6.1, lx: [300, 500, 750] },
  { id: 'hockey', name: 'Хоккей на траве, 91,4 × 55', length: 91.4, width: 55, lx: [200, 300, 500] },
  { id: 'rugby', name: 'Регби, 100 × 70', length: 100, width: 70, lx: [75, 200, 500] },
  { id: 'swimming', name: 'Бассейн, 50 × 25', length: 50, width: 25, lx: [200, 300, 500] },
  {
    id: 'universal',
    name: 'Универсальная площадка, 40 × 20',
    length: 40,
    width: 20,
    lx: [75, 200, 500],
    note: 'Размеры и уровни — обычная практика для дворовой площадки; уточните по заданию.',
  },
];

export const sportById = (id?: string) => SPORTS.find((s) => s.id === id);

/** The name of the object by its sport, e.g. "Баскетбол, 28 × 15". */
export const sportName = (id?: string) => sportById(id)?.name;

/** Usual diameters of lighting masts around a pitch of this size, m. */
export const usualGap = (sport: Sport) => Math.max(4, Math.round(Math.max(sport.length, sport.width) * 0.06));
