import { describe, expect, test } from 'vitest';
import { Solver } from '../src/core/lighting';
import { aimPolicy, DEFAULT_AIM, NORM_FAMILIES, NORMS, check, lxDigits, maurFailures, normOf, suggestNorm, worstVertical } from '../src/core/norms';
import { activeGrid } from '../src/core/project';
import { FILES, load } from './files';

describe('нормы и проверка', () => {
  const project = load(FILES.taraz);
  const results = new Solver().solve(project, activeGrid(project));

  test('сетка FIFA и УЕФА — 96 точек с пятью плоскостями', () => {
    expect(results.fifa.nx * results.fifa.ny).toBe(96);
    expect(results.fifa.planes).toHaveLength(5);
    expect(results.fifa.ev).toHaveLength(4);
    expect(results.gr).toBeGreaterThan(0);
    expect(results.gr).toBeLessThan(100);
  });

  test('каждый класс описан источником и пределами', () => {
    expect(NORMS.length).toBeGreaterThanOrEqual(18);
    for (const norm of NORMS) {
      expect(norm.source.length).toBeGreaterThan(5);
      // Требование задаётся средней или наименьшей освещённостью: ВСН 1-73 задаёт только наименьшую.
      expect((norm.eh.avg ?? 0) > 0 || (norm.eh.min ?? 0) > 0).toBe(true);
      if (norm.eh.u2 !== undefined) expect(norm.eh.u2).toBeLessThanOrEqual(1);
      if (norm.gr !== undefined) expect(norm.gr).toBeLessThanOrEqual(100);
    }
    expect(new Set(NORMS.map((n) => n.id)).size).toBe(NORMS.length);
  });

  test('политика наведения задана у каждого класса и правдоподобна', () => {
    for (const norm of NORMS) {
      const aim = aimPolicy(norm);
      expect(aim.tilt).toBeGreaterThanOrEqual(55);
      expect(aim.tilt).toBeLessThanOrEqual(85);
      for (const w of [aim.avg, aim.min, aim.eh, aim.ev, aim.gr, aim.maur]) expect(w).toBeGreaterThanOrEqual(0);
      expect(aim.margin).toBeGreaterThan(0);
      expect(aim.margin).toBeLessThan(0.2);
      // Требований, которых нет в норме, политика не выдумывает.
      expect(aim.ev > 0).toBe(norm.ev !== undefined);
    }
  });

  test('у вертикальных требований вес есть, но меньше горизонтальных', () => {
    const kff = aimPolicy(NORMS.find((n) => n.id === 'kff-4')!);
    expect(kff.ev).toBeGreaterThan(0);
    expect(kff.ev).toBeLessThan(kff.avg);
    expect(kff.ev).toBeLessThan(kff.uniformity);
    expect(aimPolicy(NORMS.find((n) => n.id === 'en-3')!).ev).toBe(0);
    expect(aimPolicy(NORMS.find((n) => n.id === 'en-3')!).tilt).toBeGreaterThanOrEqual(DEFAULT_AIM.tilt);
  });

  test('проверка возвращает все показатели проекта', () => {
    const norm = NORMS.find((n) => n.id === 'kff-4')!;
    const criteria = check(norm, results);
    const ids = criteria.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['avg', 'min', 'u2', 'u1', 'gr', 'ev0', 'ev3', 'ev3u2']));
    expect(criteria.find((c) => c.id === 'avg')!.value).toBeCloseTo(results.fifa.eh.avg, 6);
    expect(criteria.find((c) => c.id === 'avg')!.limit).toBe(norm.eh.avg);
    for (const c of criteria) expect(['pass', 'near', 'fail', 'info']).toContain(c.status);
    expect(criteria.find((c) => c.id === 'gr')!.kind).toBe('max');
  });

  test('норма судит по значению и отмечает пограничные случаи', () => {
    const base = NORMS.find((n) => n.id === 'kff-4')!;
    const status = (avg: number) =>
      check({ ...base, eh: { avg }, ev: undefined, maur: undefined }, results).find((c) => c.id === 'avg')!.status;
    const value = results.fifa.eh.avg;
    expect(status(value * 0.8)).toBe('pass');
    expect(status(value * 0.99)).toBe('near');
    expect(status(value * 1.1)).toBe('fail');
  });

  test('затемнённое поле не проходит по средней', () => {
    const dim = { ...project, luminaires: project.luminaires.map((l) => ({ ...l, flux: 1000 })) };
    const dark = new Solver().solve(dim, activeGrid(dim));
    const criteria = check(NORMS.find((n) => n.id === 'kff-4')!, dark);
    expect(criteria.find((c) => c.id === 'avg')!.status).toBe('fail');
    expect(criteria.filter((c) => c.status === 'fail').length).toBeGreaterThan(3);
  });

  test('перепады к соседям считаются по всем плоскостям', () => {
    const soft = maurFailures(results, 0.3);
    const strict = maurFailures(results, 0.95);
    expect(soft).toBeGreaterThan(0);
    expect(strict).toBeGreaterThanOrEqual(soft);
    // Одно и то же поле не может нарушать больше, чем в нём есть точек на всех плоскостях.
    expect(strict).toBeLessThanOrEqual(results.fifa.nx * results.fifa.ny * results.fifa.planes.length);
  });

  test('предложенная норма существует, худшая вертикаль находится', () => {
    const id = suggestNorm(project, results);
    expect(NORMS.some((n) => n.id === id)).toBe(true);
    expect(worstVertical(results).avg).toBe(Math.min(...results.fifa.ev.map((s) => s.avg)));
  });

  test('свои требования берутся из проекта', () => {
    const custom = normOf({ ...project, normId: 'custom', custom: { avg: 300, u2: 0.5, gr: 45 } });
    expect(custom.id).toBe('custom');
    expect(custom.eh).toEqual({ avg: 300, u2: 0.5 });
    expect(custom.gr).toBe(45);
    expect(lxDigits(99.9)).toBe(1);
    expect(lxDigits(100)).toBe(0);
  });

  test('классы разложены по семействам без потерь и повторов', () => {
    const flat = NORM_FAMILIES.flatMap((f) => f.norms);
    expect(flat.length).toBe(NORMS.length);
    expect(new Set(flat.map((n) => n.id)).size).toBe(NORMS.length);
    for (const family of NORM_FAMILIES) {
      expect(family.norms.length).toBeGreaterThan(0);
      for (const norm of family.norms) expect(norm.family).toBe(family.family);
    }
    // В семействах только настоящие классы: «свои требования» — отдельная кнопка.
    expect(NORM_FAMILIES.map((f) => f.family)).not.toContain('Свои требования');
  });
});
