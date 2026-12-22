import { describe, expect, it } from 'vitest';
import { applySport, defaultNormOf, gridFor, SPORTS, sportOf, sportsOf } from '../src/core/sports';
import { normFamilies, normsFor, normOf, check } from '../src/core/norms';
import { activeGrid } from '../src/core/project';
import { FILES, load } from './files';

describe('виды объектов', () => {
  it('у каждого вида есть площадка, семейство норм и источник', () => {
    for (const sport of SPORTS) {
      expect(sport.name.length).toBeGreaterThan(3);
      expect(sport.pa.l).toBeGreaterThan(sport.pa.w);
      expect(sport.pa.l).toBeLessThan(200);
      expect(sport.family.length).toBeGreaterThan(3);
      expect(sport.source.length).toBeGreaterThan(10);
      if (sport.place === 'hall') expect(sport.id).not.toBe('football');
    }
  });

  it('у новых видов три класса по возрастанию требований, у футбола — свои семейства', () => {
    for (const sport of SPORTS.filter((s) => s.classes.length)) {
      expect(sport.classes.map((c) => c.id)).toEqual(['i', 'ii', 'iii']);
      const [i, ii, iii] = sport.classes;
      expect(i!.eh).toBeGreaterThan(ii!.eh);
      expect(ii!.eh).toBeGreaterThan(iii!.eh);
      expect(i!.u2).toBeGreaterThanOrEqual(ii!.u2);
      expect(ii!.u2).toBeGreaterThanOrEqual(iii!.u2);
      // Зона безопасности, если задана, больше площадки.
      if (sport.ta) {
        expect(sport.ta.l).toBeGreaterThan(sport.pa.l);
        expect(sport.ta.w).toBeGreaterThan(sport.pa.w);
      }
    }
    expect(SPORTS.find((s) => s.id === 'football')!.classes).toEqual([]);
  });

  it('сетка расчёта покрывает площадку не меньше чем тремя точками', () => {
    for (const sport of SPORTS) {
      const { nx, ny } = gridFor(sport);
      expect(nx).toBeGreaterThanOrEqual(3);
      expect(ny).toBeGreaterThanOrEqual(3);
      expect(nx).toBeGreaterThan(ny === 0 ? 0 : 2);
    }
  });

  it('нормы нового вида находятся по идентификатору и проверяются по сетке проекта', () => {
    const basketball = SPORTS.find((s) => s.id === 'basketball')!;
    const class2 = normOf({ ...load(FILES.taraz), normId: defaultNormOf(basketball) });
    expect(class2.id).toBe('basketball-ii');
    expect(class2.grid).toBe('project');
    expect(class2.eh.avg).toBe(500);
    expect(class2.eh.u2).toBe(0.7);
    // Вертикальные плоскости у залов нормой не заданы — и не проверяются.
    expect(class2.ev).toBeUndefined();
  });

  it('у футбола остаются свои пять семейств, у баскетбола — одно', () => {
    expect(normFamilies('football').length).toBeGreaterThanOrEqual(5);
    expect(normFamilies('basketball').map((f) => f.family)).toEqual(['EN 12193 · баскетбол, зал']);
    expect(normsFor('basketball')).toHaveLength(3);
    expect(normsFor(undefined)).toEqual(normsFor('football'));
  });

  it('смена вида меняет площадку, сетку и класс, но не двигает мачты', () => {
    const before = load(FILES.taraz);
    const after = applySport(before, 'basketball');
    expect(after.sport).toBe('basketball');
    expect(after.pitch.l).toBe(28);
    expect(after.pitch.w).toBe(15);
    expect(after.pitch.cx).toBe(before.pitch.cx);
    expect(after.normId).toBe('basketball-ii');
    const grid = activeGrid(after);
    expect(grid.rect.l).toBe(28);
    expect(grid.nx).toBe(gridFor(SPORTS.find((s) => s.id === 'basketball')!).nx);
    expect(after.masts).toEqual(before.masts);
    expect(sportOf(after).id).toBe('basketball');
  });

  it('обратно в футбол: класс возвращается к футбольному, файл не ломается', () => {
    const before = load(FILES.taraz);
    const back = applySport(applySport(before, 'tennis'), 'football');
    expect(back.sport).toBe('football');
    expect(back.pitch.l).toBe(105);
    expect(back.pitch.w).toBe(68);
    expect(normsFor(back.sport).some((n) => n.id === back.normId)).toBe(true);
    // Старый проект без поля вида считается футболом.
    const legacy = { ...before, sport: undefined };
    expect(sportOf(legacy).id).toBe('football');
  });

  it('проверка нового вида считается по сетке проекта, а не по футбольным 96 точкам', () => {
    const project = applySport(load(FILES.taraz), 'basketball');
    const results = {
      values: new Float64Array([0, 1]),
      main: { avg: 540, min: 300, max: 900, u1: 1 / 3, u2: 300 / 540 },
      fifa: {
        nx: 8,
        ny: 12,
        planes: [],
        eh: { avg: 0, min: 0, max: 0, u1: 0, u2: 0 },
        ev: [],
      },
      observers: [],
      gr: 0,
      shade: null,
      spill: { bands: [] },
      power: 0,
      flux: 0,
    } as never;
    const criteria = check(normOf(project), results);
    const avg = criteria.find((c) => c.id === 'avg')!;
    expect(avg.value).toBe(540);
    expect(avg.status).toBe('pass');
    expect(criteria.some((c) => c.id.startsWith('ev'))).toBe(false);
  });

  it('виды делятся на открытые площадки и залы', () => {
    expect(sportsOf('hall').every((s) => s.place === 'hall')).toBe(true);
    expect(sportsOf('outdoor').every((s) => s.place === 'outdoor')).toBe(true);
    expect(sportsOf('hall').length + sportsOf('outdoor').length).toBe(SPORTS.length);
  });
});
