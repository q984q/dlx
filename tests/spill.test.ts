import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { activeGrid } from '../src/core/project';
import { SPILL_REACH, SPILL_ZONES, siteRect, spillLimit, spillRing, sumSpill } from '../src/core/spill';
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

describe('засветка за участком', () => {
  it('пределы зон — по CIE 150', () => {
    expect(SPILL_ZONES.E1.limit).toBe(2);
    expect(SPILL_ZONES.E2.limit).toBe(5);
    expect(SPILL_ZONES.E3.limit).toBe(10);
    expect(SPILL_ZONES.E4.limit).toBe(25);
    // Незаданная зона — сельская местность.
    expect(spillLimit(undefined)).toBe(5);
    expect(spillLimit('E4')).toBe(25);
  });

  it('контур идёт по границе прямоугольника с шагом около 5 м', () => {
    const ring = spillRing({ cx: 0, cy: 0, l: 100, w: 60 }, 10);
    // 120 × 80: периметр 400 м, точки через 5 м — около 80 штук.
    expect(ring.length / 3).toBeGreaterThan(60);
    expect(ring.length / 3).toBeLessThan(110);
    // Все точки лежат на контуре расширенного прямоугольника, а не внутри.
    for (let i = 0; i < ring.length; i += 3) {
      const x = Math.abs(ring[i]!);
      const y = Math.abs(ring[i + 1]!);
      const onEdge = Math.abs(x - 60) < 1e-6 || Math.abs(y - 40) < 1e-6;
      expect(onEdge).toBe(true);
    }
  });

  it('свет уходит за границу и слабеет с расстоянием', () => {
    const project = make();
    const r = new Solver().solve(project, activeGrid(project));
    expect(r.spill.rows).toHaveLength(SPILL_REACH.length);
    const near = r.spill.rows[0]!;
    const far = r.spill.rows[r.spill.rows.length - 1]!;
    expect(near.max).toBeGreaterThan(0);
    expect(near.max).toBeGreaterThan(far.max);
    expect(r.spill.max).toBeGreaterThanOrEqual(near.max);
    expect(r.spill.at).not.toBeNull();
  });

  it('без прожекторов засветки нет', () => {
    const project = { ...make(), luminaires: [] };
    const r = new Solver().solve(project, activeGrid(project));
    expect(r.spill.max).toBe(0);
    expect(r.spill.over).toBe(false);
  });

  it('предел зоны решает, превышена засветка или нет', () => {
    // Приглушаем поток в десять раз: засветка около 7 лк — это выше E1 и E2, но ниже E4.
    const base = make();
    const project = { ...base, luminaires: base.luminaires.map((l) => ({ ...l, flux: 20_000 })) };
    const strict = new Solver().solve({ ...project, spillZone: 'E1' }, activeGrid(project));
    const soft = new Solver().solve({ ...project, spillZone: 'E4' }, activeGrid(project));
    expect(strict.spill.max).toBeCloseTo(soft.spill.max, 6);
    expect(strict.spill.max).toBeGreaterThan(2);
    expect(strict.spill.max).toBeLessThan(25);
    expect(strict.spill.limit).toBe(2);
    expect(soft.spill.limit).toBe(25);
    expect(strict.spill.over).toBe(true);
    expect(soft.spill.over).toBe(false);
  });

  it('граница участка включает опоры', () => {
    const project = make();
    const site = siteRect(project);
    for (const m of project.masts) {
      expect(Math.abs(m.x - site.cx)).toBeLessThanOrEqual(site.l / 2 + 1e-9);
      expect(Math.abs(m.y - site.cy)).toBeLessThanOrEqual(site.w / 2 + 1e-9);
    }
    // Опоры стоят за освещаемой территорией — участок шире неё.
    expect(site.w).toBeGreaterThan(project.ground.w);
  });

  it('итог берёт самую освещённую полосу', () => {
    const rows = [
      { distance: 5, max: 3, avg: 1, at: [0, 0] as [number, number] },
      { distance: 10, max: 7, avg: 2, at: [5, 5] as [number, number] },
    ];
    const spill = sumSpill(rows, 'E3');
    expect(spill.max).toBe(7);
    expect(spill.distance).toBe(10);
    expect(spill.at).toEqual([5, 5]);
    expect(spill.over).toBe(false);
  });
});
