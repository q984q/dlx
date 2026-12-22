import { describe, expect, it } from 'vitest';
import { alternateLayouts, betterFix } from '../src/core/fixplan';

describe('автоисправление: как выбирается лучший вариант', () => {
  it('больше выполненных требований — всегда лучше', () => {
    expect(betterFix({ passed: 8, deficit: 300, excess: 0 }, { passed: 7, deficit: 0, excess: 0 })).toBe(true);
    expect(betterFix({ passed: 7, deficit: 0, excess: 0 }, { passed: 8, deficit: 300, excess: 0 })).toBe(false);
  });

  it('при равных требованиях решает недобор света, потом пересвет', () => {
    expect(betterFix({ passed: 5, deficit: 10, excess: 0 }, { passed: 5, deficit: 40, excess: 0 })).toBe(true);
    // Меньше пересвета лучше, если недобор одинаковый.
    expect(betterFix({ passed: 5, deficit: 0, excess: 20 }, { passed: 5, deficit: 0, excess: 90 })).toBe(true);
    // Почти одинаковый недобор — не повод считать вариант другим: разница меньше полулюкса.
    expect(betterFix({ passed: 5, deficit: 10.2, excess: 0 }, { passed: 5, deficit: 10, excess: 0 })).toBe(false);
  });

  it('раскладки перебираются начиная с тех, где мачты стоят за воротами', () => {
    // С четырёх угловых мачт вертикаль требует мачт вдоль бровок, но и углы терять нельзя.
    expect(alternateLayouts('corners')).toEqual(['mixed8', 'sides6']);
    // С восьми мачт вдоль поля вертикаль не добрать: нужны углы.
    expect(alternateLayouts('sides8')).toEqual(['mixed8', 'corners']);
    expect(alternateLayouts('mixed8')).toEqual(['corners', 'sides6']);
  });

  it('текущая раскладка не предлагается и хватает двух вариантов', () => {
    for (const layout of ['corners', 'sides4', 'sides6', 'sides8', 'mixed8'] as const) {
      const list = alternateLayouts(layout);
      expect(list).not.toContain(layout);
      expect(list.length).toBeLessThanOrEqual(2);
      expect(new Set(list).size).toBe(list.length);
    }
  });
});
