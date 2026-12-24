/**
 * Коэффициент эксплуатации, собранный из своих множителей, как его считает CIE 97 / EN 12464-1:
 *
 *   MF = LLMF · LSF · LMF · RSMF
 *
 * LLMF — спад потока лампы к моменту обслуживания, LSF — доля ещё работающих ламп, LMF — загрязнение
 * светильника между чистками, RSMF — загрязнение поверхностей помещения. Производитель даёт первые
 * два по своим кривым; здесь они приближены по паспортному сроку службы, и в отчёте сказано, что это
 * приближение. Загрязнение — по категории среды и сроку между чистками.
 */

export type Dirt = 'clean' | 'normal' | 'dirty';

export interface Upkeep {
  /** Hours the installation burns a year. */
  hoursPerYear: number;
  /** Rated life of the light source, h (L80 for LED). */
  rated: number;
  /** How often the luminaires are cleaned, months. */
  cleaning: number;
  /** Environment: clean (office, hall), normal (workshop, court), dirty (foundry, roadside). */
  dirt: Dirt;
  /** Whether the room surfaces are cleaned too, months; outdoors there are none. */
  surfaces?: number;
  indoor?: boolean;
}

export interface UpkeepResult {
  llmf: number;
  lsf: number;
  lmf: number;
  rsmf: number;
  /** MF = the product. */
  mf: number;
  /** Burning hours between cleanings, h. */
  hours: number;
  /** The words for the report. */
  note: string;
}

/** Lumen maintenance at a given share of the rated life, from an 80 %-at-rated L80 curve. */
export function llmf(hours: number, rated: number): number {
  if (!rated || rated <= 0) return 0.85;
  // LED drivers keep their flux well and then fall: 3 % in the first tenth of life, 20 % at the end.
  const share = Math.max(0, Math.min(1.5, hours / rated));
  return Math.max(0.6, 1 - 0.2 * Math.pow(share, 1.35) - 0.02 * share);
}

/** Share of the luminaires still working: LED modules do not drop out one by one like lamps did. */
export function lsf(hours: number, rated: number): number {
  if (!rated || rated <= 0) return 0.98;
  return hours >= 0.9 * rated ? 0.97 : 1;
}

/** How much of the light the dirt on the diffuser and the optics takes away. */
export function lmf(dirt: Dirt, cleaningMonths: number): number {
  // Share lost after a year without cleaning, from the CIE 97 tables for closed luminaires.
  const lossPerYear = dirt === 'clean' ? 0.08 : dirt === 'normal' ? 0.16 : 0.28;
  const years = Math.max(0.05, cleaningMonths / 12);
  return Math.max(0.5, 1 - lossPerYear * Math.pow(years, 0.75));
}

/** The room surfaces get dirty too; outdoors there is no room. */
export function rsmf(indoor: boolean, dirt: Dirt, surfacesMonths = 24): number {
  if (!indoor) return 1;
  const loss = dirt === 'clean' ? 0.03 : dirt === 'normal' ? 0.07 : 0.12;
  return Math.max(0.7, 1 - loss * (surfacesMonths / 12));
}

export function upkeep(settings: Upkeep): UpkeepResult {
  const hours = (settings.hoursPerYear * settings.cleaning) / 12;
  const ll = llmf(hours, settings.rated);
  const ls = lsf(hours, settings.rated);
  const lm = lmf(settings.dirt, settings.cleaning);
  const rs = rsmf(!!settings.indoor, settings.dirt, settings.surfaces);
  const mf = ll * ls * lm * rs;
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return {
    llmf: ll,
    lsf: ls,
    lmf: lm,
    rsmf: rs,
    mf,
    hours,
    note: `Коэффициент эксплуатации ${mf.toFixed(2).replace('.', ',')}: спад потока ${pct(ll)}, доля работающих ${pct(ls)}, загрязнение светильников ${pct(lm)}${settings.indoor ? `, поверхностей помещения ${pct(rs)}` : ''}. Расчёт на ${Math.round(hours).toLocaleString('ru-RU')} ч горения между чистками (${settings.cleaning} мес).`,
  };
}
