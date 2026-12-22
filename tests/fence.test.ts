import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { activeGrid } from '../src/core/project';
import { FENCE_DEFAULT, FENCE_SIDES, fenceOf, fenceSpans } from '../src/core/fence';
import { obstaclesOf } from '../src/core/shadows';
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

describe('ограда', () => {
  it('по умолчанию — сетка 2,4 м в трёх метрах, со всех сторон', () => {
    const project = make();
    const fence = fenceOf(project);
    expect(fence).toEqual(FENCE_DEFAULT);
    expect(fence.opaque).toBe(false);
    expect(fenceSpans(project)).toHaveLength(4);
    // Все стены проходят в трёх метрах от бровки.
    for (const span of fenceSpans(project)) {
      const xs = [span.from[0], span.to[0]];
      const ys = [span.from[1], span.to[1]];
      const nearSide = Math.min(...ys) === project.pitch.cy - project.pitch.w / 2 - 3;
      const nearEnd = Math.min(...xs) === project.pitch.cx - project.pitch.l / 2 - 3;
      expect(nearSide || nearEnd).toBe(true);
    }
  });

  it('заданные поля сливаются с умолчаниями, стороны — по отдельности', () => {
    const project = { ...make(), fence: { enabled: true, height: 4, offset: 2, opaque: true, sides: { near: true } } as never };
    const fence = fenceOf(project);
    expect(fence.height).toBe(4);
    expect(fence.opaque).toBe(true);
    expect(fence.sides.near).toBe(true);
    // Не заданные в файле стороны остаются включёнными.
    expect(fence.sides.far).toBe(true);
    expect(fence.offset).toBe(2);
  });

  it('включённые стороны превращаются в отрезки', () => {
    const project = make();
    const only = { ...project, fence: { ...FENCE_DEFAULT, sides: { near: true, far: false, left: false, right: false } } };
    const spans = fenceSpans(only);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.side).toBe('near');
    // Отступ меняет длину стены.
    const wide = { ...project, fence: { ...FENCE_DEFAULT, offset: 10 } };
    expect(Math.abs(fenceSpans(wide)[0]!.to[0] - fenceSpans(wide)[0]!.from[0])).toBeCloseTo(project.pitch.l + 20, 6);
  });

  it('выключенная ограда не рисуется и не мешает', () => {
    const project = { ...make(), fence: { ...FENCE_DEFAULT, enabled: false, opaque: true } };
    expect(fenceSpans(project)).toHaveLength(0);
    expect(obstaclesOf(project)).toHaveLength(0);
  });

  it('сетка свет не держит, глухой забор держит', () => {
    const project = make();
    expect(obstaclesOf({ ...project, fence: { ...FENCE_DEFAULT, opaque: false } })).toHaveLength(0);
    const walls = obstaclesOf({ ...project, fence: { ...FENCE_DEFAULT, opaque: true, height: 3 } });
    expect(walls).toHaveLength(4);
    expect(walls.every((w) => w.label === 'забор')).toBe(true);
    expect(walls.every((w) => w.max[2] === 3)).toBe(true);
  });

  it('глухой забор даёт тень, высокий — сильнее', () => {
    const base = make();
    const net = new Solver().solve(base, activeGrid(base));
    expect(net.shade).toBeNull();
    const low = { ...base, fence: { ...FENCE_DEFAULT, opaque: true, height: 1, offset: 1 } };
    const lowR = new Solver().solve(low, activeGrid(low));
    const tall = { ...base, fence: { ...FENCE_DEFAULT, opaque: true, height: 6, offset: 1 } };
    const tallR = new Solver().solve(tall, activeGrid(tall));
    expect(lowR.shade).not.toBeNull();
    const shaded = (r: { shade: Float64Array | null }) => Array.from(r.shade ?? []).filter((v) => v > 0.02).length;
    expect(shaded(tallR)).toBeGreaterThanOrEqual(shaded(lowR));
    // Тень не добавляет света.
    expect(tallR.main.avg).toBeLessThanOrEqual(net.main.avg + 1e-9);
  });

  it('стороны перечислены по-русски', () => {
    expect(FENCE_SIDES.map((s) => s.name)).toEqual(['Ближняя', 'Дальняя', 'Левая', 'Правая']);
  });
});
