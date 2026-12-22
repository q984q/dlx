import type { Results } from './lighting.ts';
import { normOf } from './norms.ts';
import { newId, type Project } from './project.ts';

/**
 * Варианты проекта: снимок установки с посчитанными показателями.
 *
 * Нужны для разговора «а если шесть мачт вместо четырёх» — вместо пересказа в отчёте
 * остаётся таблица: что было, что стало, чем отличается. Снимок хранит только итог
 * расчёта и короткое описание установки, а не весь проект: типы прожекторов с кривыми
 * силы света весят больше всего остального, и дублировать их на каждый вариант незачем.
 */

export interface VariantMetrics {
  /** Средняя горизонтальная освещённость, лк. */
  eh: number;
  emin: number;
  /** Eмин / Eср. */
  u2: number;
  /** Eмин / Eмакс. */
  u1: number;
  /** Наибольший GR. */
  gr: number;
  /** Средняя вертикаль по худшей из четырёх плоскостей, лк; 0 — не считалась. */
  ev: number;
  /** Вт. */
  power: number;
  /** лм. */
  flux: number;
  /** Наибольшая засветка за границей участка, лк. */
  spill: number;
}

export interface Variant {
  id: string;
  name: string;
  /** Когда снят, мс. */
  at: number;
  normId: string;
  /** Число мачт. */
  masts: number;
  /** Высоты одной строкой: «20 м» или «12–20 м». */
  height: string;
  /** Число прожекторов. */
  lamps: number;
  /** Типы прожекторов с количеством: «1250W-20° × 120». */
  device: string;
  metrics: VariantMetrics;
}

/** Сколько вариантов держим в проекте: больше — уже не разговор, а свалка. */
export const VARIANT_LIMIT = 12;

const num = (v: number, digits = 0) => {
  const fixed = v.toFixed(digits);
  return (digits > 0 ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed).replace('.', ',');
};

/** Высоты мачт одной строкой. */
export function heightLabel(project: Project): string {
  const list = [...new Set(project.masts.map((m) => Math.round(m.h * 10) / 10))].sort((a, b) => a - b);
  if (list.length === 0) return '—';
  if (list.length === 1) return `${num(list[0]!)} м`;
  return `${num(list[0]!)}–${num(list[list.length - 1]!)} м`;
}

/** Что за прожекторы стоят: по типам, с количеством. */
export function deviceLabel(project: Project): string {
  const rows = project.types
    .map((t) => ({ t, count: project.luminaires.filter((l) => l.typeId === t.id).length }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
  if (rows.length === 0) return 'нет прожекторов';
  const head = rows.slice(0, 2).map((r) => `${r.t.name} × ${r.count}`);
  return rows.length > 2 ? `${head.join(', ')} и ещё ${rows.length - 2}` : head.join(', ');
}

/** Показатели текущего расчёта в виде, пригодном для сравнения. */
export function metricsOf(project: Project, results: Results): VariantMetrics {
  const norm = normOf(project);
  const h = norm.grid === 'fifa' ? results.fifa.eh : results.main;
  const planes = results.fifa.ev.map((s) => s.avg);
  return {
    eh: h.avg,
    emin: h.min,
    u2: h.u2,
    u1: h.u1,
    gr: results.gr,
    ev: planes.length ? Math.min(...planes) : 0,
    power: results.power,
    flux: results.flux,
    spill: results.spill?.max ?? 0,
  };
}

/** Снимок варианта: имя, описание установки и посчитанные показатели. */
export function variantOf(project: Project, results: Results, name?: string, at = Date.now()): Variant {
  return {
    id: newId('v'),
    name: name?.trim() || `Вариант ${(project.variants?.length ?? 0) + 1}`,
    at,
    normId: project.normId,
    masts: project.masts.length,
    height: heightLabel(project),
    lamps: project.luminaires.length,
    device: deviceLabel(project),
    metrics: metricsOf(project, results),
  };
}

/** Вариант добавляется в конец; старые сверх предела уходят. */
export function withVariant(list: readonly Variant[] | undefined, variant: Variant): Variant[] {
  return [...(list ?? []), variant].slice(-VARIANT_LIMIT);
}

/** Насколько вариант отличается от текущего расчёта — для колонки «разница». */
export const delta = (variant: number, current: number): number => variant - current;
