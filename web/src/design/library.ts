/**
 * Typical LED floodlights for a first estimate when there is no manufacturer file at hand.
 * They are not real products: a round beam with a realistic flux and power.
 */
import type { Standard } from '../calc/standards';
import type { LumType, Photometry } from '../model';
import { integrateFlux } from '../photometry/expand';

/** A round beam of the given width at half peak; `sharpness` sets how fast it falls off. */
function roundBeam(angle: number, sharpness: number): Photometry {
  const g = Array.from({ length: 37 }, (_, k) => k * 2.5);
  const half = angle / 2;
  const row = g.map((v) => Math.exp(-Math.LN2 * (v / half) ** sharpness) + 0.004 * Math.cos((v * Math.PI) / 180) ** 2);
  const scale = 1000 / integrateFlux({ c: [0], g, i: [row] });
  return { c: [0], g, i: [row.map((v) => Math.round(v * scale * 10) / 10)] };
}

const typical = (watts: number, angle: number, sharpness: number, flux: number): LumType => ({
  id: `typical-${watts}-${angle}`,
  name: `Типовой LED ${watts} Вт, луч ${angle}°`,
  photometry: roundBeam(angle, sharpness),
  flux,
  power: watts,
  lumArea: [0.5, 0.5],
  offset: 0.15,
  source: 'ies',
});

/** Indoor luminaires: wide, soft beams of the usual ceiling fixtures, again only a model. */
const indoor = (watts: number, angle: number, flux: number, name: string): LumType => ({
  id: `indoor-${watts}`,
  name,
  photometry: roundBeam(angle, 2),
  flux,
  power: watts,
  lumArea: [0.6, 0.6],
  offset: 0.05,
  source: 'ies',
});

export const TYPICAL: LumType[] = [
  typical(200, 60, 3, 28000),
  typical(300, 40, 3, 42000),
  typical(600, 30, 2.7, 84000),
  typical(1200, 20, 2.4, 170000),
  typical(1200, 40, 3, 168000),
  typical(1500, 15, 2.2, 210000),
  indoor(36, 110, 3600, 'Типовой офисный 36 Вт, 3600 лм'),
  indoor(50, 120, 6000, 'Типовой ЖКХ 50 Вт, 6000 лм'),
  indoor(100, 120, 12000, 'Типовой промышленный 100 Вт, 12 000 лм'),
  indoor(150, 90, 19000, 'Типовой зал 150 Вт, 19 000 лм'),
  indoor(200, 90, 26000, 'Типовой зал 200 Вт, 26 000 лм'),
  indoor(300, 90, 42000, 'Типовой зал 300 Вт, 42 000 лм'),
];

/**
 * Court floodlights: a club tennis court hangs two of these on each of four columns at 10 m, and that
 * is the scheme a fitter recognises. They live apart from the library the auto-design searches, so
 * that a 75-lux training pitch is still offered a plan with a few big floodlights rather than ninety
 * small ones.
 */
export const COURT: LumType[] = [typical(100, 60, 3, 14000), typical(150, 60, 3, 21000)];

/** What a template may hang: the trade's floodlights plus the small ones a court takes. */
export const TEMPLATE_TYPES: LumType[] = [...TYPICAL, ...COURT];

export const isTypical = (type: LumType) => type.id.startsWith('typical-');

/** Floodlights of this type a pitch needs for the standard, judging by luminous flux alone. */
export const lampsByFlux = (std: Standard, area: number, type: LumType, maintenance: number) =>
  (Math.max(std.eh.avg, (std.ev?.avg ?? 0) * 1.4) * area) / (type.flux * 0.45 * maintenance);
