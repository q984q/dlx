import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { activeGrid } from '../src/core/project';
import { normOf } from '../src/core/norms';
import { VARIANT_LIMIT, deviceLabel, heightLabel, metricsOf, variantOf, withVariant } from '../src/core/variants';
import type { Variant } from '../src/core/variants';
import { FILES, load } from './files';

const make = () => {
  const lib = load(FILES.taraz);
  return createProject(
    {
      name: 't',
      l: 105,
      w: 68,
      layout: 'sides4',
      offset: 16,
      height: 20,
      type: lib.types[0]!,
      perMast: 10,
      normId: 'en-1',
      maintenance: 0.8,
    },
    lib.types,
  );
};

const fake = (name: string): Variant => ({
  id: name,
  name,
  at: 0,
  normId: 'en-1',
  masts: 4,
  height: '20 м',
  lamps: 40,
  device: 'x',
  metrics: { eh: 500, emin: 300, u2: 0.6, u1: 0.5, gr: 40, ev: 0, power: 40_000, flux: 4e6, spill: 0 },
});

describe('варианты проекта', () => {
  it('показатели снимаются с текущего расчёта', () => {
    const project = make();
    const results = new Solver().solve(project, activeGrid(project));
    const m = metricsOf(project, results);
    // Горизонталь берётся по той сетке, которой проверяет класс.
    const h = normOf(project).grid === 'fifa' ? results.fifa.eh : results.main;
    expect(m.eh).toBeCloseTo(h.avg, 6);
    expect(m.emin).toBeCloseTo(h.min, 6);
    expect(m.u2).toBeCloseTo(h.u2, 6);
    expect(m.gr).toBeCloseTo(results.gr, 6);
    // Вертикаль — по худшей из четырёх плоскостей.
    expect(m.ev).toBeCloseTo(Math.min(...results.fifa.ev.map((s) => s.avg)), 6);
    expect(m.power).toBeCloseTo(results.power, 6);
    expect(m.spill).toBeCloseTo(results.spill.max, 6);
  });

  it('снимок описывает установку словами', () => {
    const project = make();
    const results = new Solver().solve(project, activeGrid(project));
    const v = variantOf(project, results, undefined, 1000);
    expect(v.at).toBe(1000);
    expect(v.masts).toBe(4);
    expect(v.lamps).toBe(project.luminaires.length);
    expect(v.height).toBe('20 м');
    expect(v.normId).toBe('en-1');
    expect(v.name).toMatch(/^Вариант \d+$/);
    expect(v.device).toContain('×');
    expect(variantOf(project, results, '  Шесть мачт  ').name).toBe('Шесть мачт');
  });

  it('в проекте держится не больше предела вариантов', () => {
    let list: Variant[] = [];
    for (let i = 0; i < VARIANT_LIMIT + 3; i++) list = withVariant(list, fake(`v${i}`));
    expect(list).toHaveLength(VARIANT_LIMIT);
    // Уходят самые старые, новые остаются.
    expect(list[list.length - 1]!.name).toBe(`v${VARIANT_LIMIT + 2}`);
    expect(list.some((v) => v.name === 'v0')).toBe(false);
  });

  it('высоты и типы прожекторов читаются по-русски', () => {
    const project = make();
    expect(heightLabel(project)).toBe('20 м');
    expect(heightLabel({ ...project, masts: [] })).toBe('—');
    const mixed = { ...project, masts: [{ ...project.masts[0]!, h: 12 }, ...project.masts.slice(1)] };
    expect(heightLabel(mixed)).toBe('12–20 м');
    expect(deviceLabel(project)).toContain('×');
    expect(deviceLabel({ ...project, luminaires: [] })).toBe('нет прожекторов');
  });
});
