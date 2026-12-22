import { describe, expect, it } from 'vitest';
import { advice } from '../src/core/advice';
import { Solver } from '../src/core/lighting';
import { check, normOf } from '../src/core/norms';
import { activeGrid } from '../src/core/project';
import { FILES, load } from './files';

const review = (file: string, normId: string) => {
  const project = { ...load(file), normId };
  const results = new Solver().solve(project, activeGrid(project));
  const n = normOf(project);
  return { project, results, n, items: advice(project, n, results, check(n, results)) };
};

describe('рекомендации', () => {
  it('на реальном проекте есть замечания с числами и без пустых полей', () => {
    const { items } = review(FILES.taraz, 'kff-4');
    expect(items.length).toBeGreaterThan(0);
    for (const a of items) {
      expect(a.title.length).toBeGreaterThan(5);
      expect(a.body.length).toBeGreaterThan(20);
      expect(a.body).not.toMatch(/NaN|undefined|Infinity/);
      expect(['ok', 'warn', 'fail']).toContain(a.tone);
    }
  });

  it('недобор средней советует конкретное число прожекторов', () => {
    const { items } = review(FILES.timur, 'fifa-a');
    const item = items.find((a) => a.id === 'average');
    expect(item).toBeDefined();
    expect(item!.tone).toBe('fail');
    expect(item!.body).toMatch(/\d+ прожектор/);
  });

  it('пересвет предлагает снять прожекторы', () => {
    const { items } = review(FILES.stadium, 'en-3');
    const item = items.find((a) => a.id === 'overbright');
    expect(item).toBeDefined();
    expect(item!.body).toMatch(/снять примерно \d+ прожектор/);
  });

  it('вертикальные требования объясняют, что нужны мачты вдоль бровок', () => {
    const { items } = review(FILES.taraz, 'kff-4');
    const item = items.find((a) => a.id === 'vertical');
    expect(item).toBeDefined();
    expect(item!.body).toMatch(/вдоль бровок/);
  });

  it('о слепящем действии говорится, только если норма его ограничивает', () => {
    const kff = review(FILES.taraz, 'kff-4');
    expect(kff.items.find((a) => a.id === 'glare')).toBeUndefined();
    const en = review(FILES.small, 'en-3');
    const glare = en.items.find((a) => a.id === 'glare');
    expect(glare ?? en.items.find((a) => a.id === 'tilt')).toBeDefined();
  });

  it('когда всё выполнено — одна спокойная запись вместо списка проблем', () => {
    const { items } = review(FILES.timur, 'en-3');
    expect(items.some((a) => a.id === 'pass' || a.tone === 'ok')).toBe(true);
  });
});
