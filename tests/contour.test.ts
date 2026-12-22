import { describe, expect, test } from 'vitest';
import { contour, niceLevels } from '../src/core/contour';

const N = 21;
// Круглое пятно: 100 лк в центре, на 10 клетках от центра — ноль.
const field = Array.from({ length: N * N }, (_, k) => {
  const i = k % N;
  const j = Math.floor(k / N);
  return 100 - Math.hypot(i - 10, j - 10) * 10;
});

describe('изолинии', () => {
  test('контур 50 лк — окружность радиуса 5 клеток', () => {
    const loops = contour(field, N, N, 50);
    expect(loops.length).toBe(1);
    const points = loops[0]!.points;
    expect(points.length).toBeGreaterThan(20);
    for (let k = 0; k < points.length; k += 2) {
      const r = Math.hypot(points[k]! - 10, points[k + 1]! - 10);
      expect(r).toBeGreaterThan(4.5);
      expect(r).toBeLessThan(5.5);
    }
    expect(loops[0]!.border.every((b) => b === 0)).toBe(true);
  });

  test('уровень выше максимума даёт пустоту, у вершины — маленькое кольцо', () => {
    expect(contour(field, N, N, 150)).toHaveLength(0);
    const top = contour(field, N, N, 95);
    expect(top.length).toBe(1);
    for (let k = 0; k < top[0]!.points.length; k += 2) {
      expect(Math.hypot(top[0]!.points[k]! - 10, top[0]!.points[k + 1]! - 10)).toBeLessThan(1.1);
    }
  });

  test('уровни круглые и по возрастанию', () => {
    const levels = niceLevels(1600);
    expect(levels.length).toBeLessThanOrEqual(10);
    expect(levels.length).toBeGreaterThan(3);
    for (let i = 0; i < levels.length; i++) {
      expect(levels[i]!).toBeLessThan(1600);
      if (i) expect(levels[i]!).toBeGreaterThan(levels[i - 1]!);
    }
    expect(niceLevels(0)).toEqual([]);
  });
});
