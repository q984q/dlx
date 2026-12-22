import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { activeGrid } from '../src/core/project';
import { obstaclesOf, visibleMask } from '../src/core/shadows';
import { FILES, load } from './files';

const make = (stands: { rows: number; tread: number; rise: number; gap: number } | undefined) => {
  const lib = load(FILES.taraz);
  const base = createProject(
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
  return stands ? { ...base, stands } : base;
};

describe('тени от трибун', () => {
  it('без трибун препятствий нет и затенения тоже', () => {
    const project = make(undefined);
    expect(obstaclesOf(project)).toHaveLength(0);
    const r = new Solver().solve(project, activeGrid(project));
    expect(r.shade).toBeNull();
  });

  it('высокая трибуна за мачтами закрывает ближние к ней точки', () => {
    const project = make({ rows: 20, tread: 0.9, rise: 0.45, gap: 4 });
    expect(obstaclesOf(project)).toHaveLength(2);
    const withStands = new Solver().solve(project, activeGrid(project));
    const without = new Solver().solve({ ...project, stands: undefined }, activeGrid(project));
    expect(withStands.shade).not.toBeNull();
    const shaded = Array.from(withStands.shade!).filter((v) => v > 0.3).length;
    expect(shaded).toBeGreaterThan(0);
    // Тень не добавляет света: средняя с трибуной не выше, чем без неё.
    expect(withStands.main.avg).toBeLessThan(without.main.avg);
  });

  it('маска видимости отмечает закрытые узлы', () => {
    const project = make({ rows: 20, tread: 0.9, rise: 0.45, gap: 4 });
    const obstacles = obstaclesOf(project);
    const points = new Float64Array([0, 0, 0, 40, 0, 0, 0, 34.5, 0]);
    // Прожектор в 20 м за трибуной: центр поля виден поверх кромки, ближняя к трибуне точка — нет.
    const mask = visibleMask([0, 60, 20], points, obstacles);
    expect(mask[2]).toBe(0);
    expect(mask[0]).toBe(1);
  });
});
