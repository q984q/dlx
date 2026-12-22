/** Judges calculated figures against a standard; the panel, the report and the designer all use this. */
import { formatLux, fmt } from '../render/colormap';
import type { Stats } from './illuminance';
import { VERTICAL, type VerticalPlane } from './planes';
import type { Standard } from './standards';

export interface Figures {
  eh: Stats;
  ev?: Record<VerticalPlane, Stats>;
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
}

// Values are compared as they are printed: whole lux and two decimals.
const atLeast = (value: number, need: number, decimals: number) => Math.round(value * 10 ** decimals) >= Math.round(need * 10 ** decimals);
const miss = (value: number, need: number) => Math.max(0, (need - value) / need);

export function checkStandard(std: Standard, figures: Figures): Check[] {
  const checks: Check[] = [];
  const lux = (id: string, label: string, value: number, need: number) => {
    const ok = atLeast(value, need, value >= 100 ? 0 : 1);
    checks.push({ id, label, need: `≥ ${need}`, value: formatLux(value), ok, short: ok ? 0 : miss(value, need) });
  };
  const ratio = (id: string, label: string, value: number, need: number) => {
    const ok = atLeast(value, need, 2);
    checks.push({ id, label, need: `≥ ${fmt(need, 2)}`, value: fmt(value, 2), ok, short: ok ? 0 : miss(value, need) });
  };

  const { eh, ev } = figures;
  lux('eh-avg', 'Eг средняя, лк', eh.avg, std.eh.avg);
  if (std.eh.u1) ratio('eh-u1', 'Eг мин/макс', eh.u1, std.eh.u1);
  if (std.eh.u2) ratio('eh-u2', 'Eг мин/ср', eh.u0, std.eh.u2);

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
