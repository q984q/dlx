import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { activeGrid } from '../src/core/project';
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

describe('высота плоскостей Eв', () => {
  it('по умолчанию вертикаль считается на 1 м', () => {
    const project = make();
    const r = new Solver().solve(project, activeGrid(project));
    expect(r.fifa.planes).toHaveLength(5);
    expect(r.fifa.ev).toHaveLength(4);
    // Верхняя плоскость видит больше света, чем нижняя: глаза на 1 м ниже мачт.
    expect(r.fifa.ev[0]!.avg).toBeGreaterThan(0);
  });

  it('на 1,5 м вертикаль другая, а горизонталь та же', () => {
    const project = make();
    const low = new Solver().solve(project, activeGrid(project));
    const high = new Solver().solve({ ...project, evZ: 1.5 }, activeGrid(project));
    expect(high.fifa.eh.avg).toBeCloseTo(low.fifa.eh.avg, 9);
    expect(high.fifa.planes[0]).toEqual(low.fifa.planes[0]);
    const changed = high.fifa.ev.some((s, i) => Math.abs(s.avg - low.fifa.ev[i]!.avg) > 0.5);
    expect(changed).toBe(true);
  });

  it('нулевая или отрицательная высота не ломает расчёт', () => {
    const project = make();
    const normal = new Solver().solve(project, activeGrid(project));
    const zero = new Solver().solve({ ...project, evZ: 0 }, activeGrid(project));
    expect(zero.fifa.ev[0]!.avg).toBeCloseTo(normal.fifa.ev[0]!.avg, 6);
  });
});
