import { describe, expect, it } from 'vitest';
import { zoneMap, zoneOf } from '../src/core/zones';

const pitch = { cx: 0, cy: 0, l: 100, w: 60 };

describe('куда светит прожектор', () => {
  it('центр и углы поля названы по-русски', () => {
    expect(zoneOf(pitch, 0, 0)).toBe('центр поля');
    expect(zoneOf(pitch, -50, -30)).toBe('левый нижний угол');
    expect(zoneOf(pitch, 50, 30)).toBe('правый верхний угол');
    expect(zoneOf(pitch, -50, 0)).toBe('левый край');
    expect(zoneOf(pitch, 0, 30)).toBe('верх, центр');
  });

  it('луч мимо поля виден отдельно', () => {
    expect(zoneOf(pitch, -80, 0)).toBe('мимо поля');
    expect(zoneOf(pitch, 0, 45)).toBe('мимо поля');
  });

  it('смещённое поле считается от своего центра', () => {
    const moved = { cx: 120, cy: -40, l: 100, w: 60 };
    expect(zoneOf(moved, 120, -40)).toBe('центр поля');
    expect(zoneOf(moved, 170, -70)).toBe('правый нижний угол');
  });
});

describe('зоны → прожекторы', () => {
  const project = {
    pitch: { cx: 0, cy: 0, l: 100, w: 60 },
    masts: [{ id: 'a' }, { id: 'b' }],
    luminaires: [
      { mastId: 'a', aim: [0, 0, 0] as const },
      { mastId: 'a', aim: [-50, -30, 0] as const },
      { mastId: 'b', aim: [50, 30, 0] as const },
      { mastId: 'b', aim: [-40, 0, 0] as const },
      { mastId: 'b', aim: [0, 45, 0] as const },
    ],
  };

  it('считает, сколько прожекторов каждой мачты куда светит', () => {
    const map = zoneMap(project);
    expect(map.zones).toHaveLength(9);
    const cell = (col: number, row: number) => map.zones.find((z) => z.col === col && z.row === row)!;
    expect(cell(0, 0).name).toBe('центр поля');
    expect(cell(0, 0).shares).toEqual([{ mastId: 'a', count: 1 }]);
    expect(cell(-1, -1).shares).toEqual([{ mastId: 'a', count: 1 }]);
    expect(cell(1, 1).shares).toEqual([{ mastId: 'b', count: 1 }]);
    expect(cell(-1, 0).shares).toEqual([{ mastId: 'b', count: 1 }]);
    // Луч мимо поля в зоны не попадает, но виден отдельно.
    expect(map.outside).toBe(1);
  });

  it('пустая зона остаётся с пустым списком', () => {
    const map = zoneMap(project);
    expect(map.zones.find((z) => z.col === 1 && z.row === -1)!.shares).toEqual([]);
  });

  it('сумма по зонам и мимо поля равна числу прожекторов', () => {
    const map = zoneMap(project);
    const inside = map.zones.reduce((n, z) => n + z.shares.reduce((s, x) => s + x.count, 0), 0);
    expect(inside + map.outside).toBe(project.luminaires.length);
  });
});
