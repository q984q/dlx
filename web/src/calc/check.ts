/** Judges calculated figures against a standard; the panel, the report and the designer all use this. */
import { formatLux, fmt } from '../render/colormap';
import type { Stats } from './illuminance';
import { VERTICAL, type VerticalPlane } from './planes';
import type { Standard } from './standards';

/** What the verdict on evenness rests on, and where that figure comes from. */
export interface Judged {
  u0: number;
  u1: number;
  min: number;
  /** grid: the nodes of the norm grid; dense: a 1 m raster; direct: the light before reflections. */
  basis: 'grid' | 'dense' | 'direct';
}

export interface Figures {
  eh: Stats;
  /** The direct light before the reflected addition, when the project is a room. */
  direct?: Stats;
  judged?: Judged;
  /** Reflected illuminance added in a room, lx. */
  reflected?: number;
  ev?: Record<VerticalPlane, Stats>;
  /** Прицельная площадь (TA): when the file has a grid of that name, EN 12193 asks it to get 75 % of und PA. */
  ta?: Stats;
  /** Highest glare rating, if it has been calculated. */
  gr?: number;
  /** Worst UGR indoors, if it has been calculated. */
  ugr?: number;
}

export interface Check {
  id: string;
  label: string;
  /** The requirement as text, e.g. "≥ 500". */
  need: string;
  value: string;
  /** null: not calculated yet. */
  ok: boolean | null;
  /** How far from the requirement, as a fraction of it (0 when met). */
  short: number;
  /** Where the figure comes from, when the row is compared on a different basis than the rest. */
  basis?: Judged['basis'];
}

// Values are compared as they are printed: whole lux and two decimals.
const atLeast = (value: number, need: number, decimals: number) => Math.round(value * 10 ** decimals) >= Math.round(need * 10 ** decimals);
const miss = (value: number, need: number) => Math.max(0, (need - value) / need);

export function checkStandard(std: Standard, figures: Figures, maintenance?: number): Check[] {
  const checks: Check[] = [];
  const lux = (id: string, label: string, value: number, need: number) => {
    const ok = atLeast(value, need, value >= 100 ? 0 : 1);
    checks.push({ id, label, need: `≥ ${need}`, value: formatLux(value), ok, short: ok ? 0 : miss(value, need) });
  };
  const ratio = (id: string, label: string, value: number, need: number) => {
    const ok = atLeast(value, need, 2);
    checks.push({ id, label, need: `≥ ${fmt(need, 2)}`, value: fmt(value, 2), ok, short: ok ? 0 : miss(value, need) });
  };

  const { eh, ev, judged } = figures;
  // Evenness is compared on the light itself: the raster minimum outdoors, the direct light in a
  // room. `eh` still carries the averages the lux rows are checked against.
  const u0 = judged?.u0 ?? eh.u0;
  const u1 = judged?.u1 ?? eh.u1;
  lux('eh-avg', 'Eг средняя, лк', eh.avg, std.eh.avg);
  if (std.eh.u1) ratio('eh-u1', 'Eг мин/макс', u1, std.eh.u1);
  if (std.eh.u2) ratio('eh-u2', 'Eг мин/ср', u0, std.eh.u2);
  if (judged) {
    const row = (id: 'eh-u1' | 'eh-u2') => checks.find((c) => c.id === id);
    for (const id of ['eh-u1', 'eh-u2'] as const) {
      const c = row(id);
      if (c) c.basis = judged.basis;
    }
  }

  if (std.ev && ev) {
    // The requirement applies to every direction, so the row shows the worst one.
    const worst = (pick: (s: Stats) => number) => VERTICAL.reduce((a, b) => (pick(ev[b]) < pick(ev[a]) ? b : a));
    const row = (id: string, label: string, pick: (s: Stats) => number, need: number, kind: typeof lux) =>
      kind(id, label, pick(ev[worst(pick)]), need);
    row('ev-avg', 'Eв средняя, лк', (s) => s.avg, std.ev.avg, lux);
    if (std.ev.min) row('ev-min', 'Eв минимальная, лк', (s) => s.min, std.ev.min, lux);
    if (std.ev.u1) row('ev-u1', 'Eв мин/макс', (s) => s.u1, std.ev.u1, ratio);
    if (std.ev.u2) row('ev-u2', 'Eв мин/ср', (s) => s.u0, std.ev.u2, ratio);
  }

  // An installation below the maintenance factor the document allows fails even when the calculation
  // agrees: 0,90 for LED floods and 0,80 only for gas discharge (UEFA Stadium Lighting Guide 2023).
  if (std.maintenanceMin !== undefined && maintenance !== undefined && maintenance + 1e-9 < std.maintenanceMin) {
    const need = fmt(std.maintenanceMin, 2);
    checks.push({
      id: 'mf',
      label: 'Коэф. эксплуатации КЭ',
      need: `≥ ${need}`,
      value: fmt(maintenance, 2),
      ok: false,
      short: (std.maintenanceMin - maintenance) / std.maintenanceMin,
    });
  }

  // The aiming area (TA) gets 75 % of the playing area (PA) by illuminance and by evenness: the light
  // on the run-off is what the players and the cameras see at the edge of the play.
  if (figures.ta && !std.indoor) {
    const ta = figures.ta;
    const needAvg = std.eh.avg * 0.75;
    const needU0 = (judged?.u0 ?? eh.u0) * 0.75;
    const okAvg = atLeast(ta.avg, needAvg, ta.avg >= 100 ? 0 : 1);
    checks.push({
      id: 'ta-avg',
      label: 'TA: Eср от PA, лк',
      need: `≥ 75 % от PA (${formatLux(needAvg)})`,
      value: formatLux(ta.avg),
      ok: okAvg,
      short: okAvg ? 0 : miss(ta.avg, needAvg),
    });
    const okU0 = atLeast(ta.u0, needU0, 2);
    checks.push({
      id: 'ta-u0',
      label: 'TA: Eмин/Eср от PA',
      need: `≥ 75 % от PA (${fmt(needU0, 2)})`,
      value: fmt(ta.u0, 2),
      ok: okU0,
      short: okU0 ? 0 : miss(ta.u0, needU0),
    });
  }

  // Indoors the glare scale is UGR: a different figure from the outdoor GR, both never together.
  if (std.ugr !== undefined) {
    const ugr = figures.ugr;
    const ok = ugr === undefined ? null : Math.round(ugr) <= std.ugr;
    checks.push({
      id: 'ugr',
      label: 'Ослеплённость UGR',
      need: `≤ ${std.ugr}`,
      value: ugr === undefined ? '…' : fmt(ugr),
      ok,
      short: ok === false ? (ugr! - std.ugr) / std.ugr : 0,
    });
  }

  if (std.indoor) return checks;
  const gr = figures.gr;
  const ok = gr === undefined ? null : Math.round(gr) <= std.gr;
  checks.push({
    id: 'gr',
    label: 'Ослеплённость GR',
    need: `≤ ${std.gr}`,
    value: gr === undefined ? '…' : fmt(gr),
    ok,
    short: ok === false ? (gr! - std.gr) / std.gr : 0,
  });
  return checks;
}

export const passes = (checks: Check[]) => checks.every((c) => c.ok === true);

/** "Eг ≥ 800 лк (мин/макс 0,4 · мин/ср 0,5), Eв ≥ 350 лк, GR ≤ 50" */
export function describeStandard(std: Standard): string {
  const short = (v: number) => String(v).replace('.', ',');
  const uniformity = (r: { u1?: number; u2?: number }) =>
    [r.u1 && `мин/макс ${short(r.u1)}`, r.u2 && `мин/ср ${short(r.u2)}`].filter(Boolean).join(' · ');
  const part = (name: string, r: Standard['eh']) => {
    const extra = [r.min && `мин. ${r.min} лк`, uniformity(r)].filter(Boolean).join(' · ');
    return `${name} ≥ ${r.avg} лк${extra ? ` (${extra})` : ''}`;
  };
  return [
    part('Eг', std.eh),
    std.ev && part('Eв', std.ev),
    std.indoor ? std.ugr && `UGR ≤ ${std.ugr}` : `GR ≤ ${std.gr}`,
    `Ra ≥ ${std.ra}`,
  ]
    .filter(Boolean)
    .join(', ');
}
