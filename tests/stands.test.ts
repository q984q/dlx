import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { activeGrid } from '../src/core/project';
import { STANDS_DEFAULT, inStand, standBands, standDepth, standHeight, standOuter, standsOf } from '../src/core/stands';
import { obstaclesOf } from '../src/core/shadows';
import { mastIssues } from '../src/core/rules';
import { FILES, load } from './files';

const make = () => {
  const lib = load(FILES.taraz);
  return createProject(
    { name: 't', l: 105, w: 68, layout: 'sides4', offset: 16, height: 20, type: lib.types[0]!, perMast: 10, normId: 'en-1', maintenance: 0.8 },
    lib.types,
  );
};

const withStands = (patch: Partial<typeof STANDS_DEFAULT> = {}) => ({
  ...make(),
  stands: { ...STANDS_DEFAULT, ...patch },
});

describe('трибуны', () => {
  it('по умолчанию — восемь рядов по 0,9 м с подъёмом 0,4 м в восьми метрах', () => {
    const stands = standsOf(make());
    expect(stands).toEqual(STANDS_DEFAULT);
    expect(standHeight(stands)).toBeCloseTo(3.2, 6);
    expect(standDepth(stands)).toBeCloseTo(7.2, 6);
    expect(standOuter(stands)).toBeCloseTo(15.2, 6);
  });

  it('старый файл без поля «за воротами» читается как две трибуны вдоль бровок', () => {
    const project = { ...make(), stands: { rows: 6, tread: 0.8, rise: 0.3, gap: 10 } };
    expect(standsOf(project).behindGoals).toBe(false);
    expect(standBands(project)).toHaveLength(2);
  });

  it('высота трибуны — это ряды на подъём, и она же верх полосы', () => {
    const project = withStands({ rows: 20, rise: 0.5 });
    const bands = standBands(project);
    expect(standHeight(project.stands!)).toBeCloseTo(10, 6);
    expect(bands.every((b) => b.top === 10)).toBe(true);
  });

  it('полосы вдоль бровок идут на пять метров за углы, за воротами — за лицевые линии', () => {
    const project = withStands({ behindGoals: true });
    const bands = standBands(project);
    expect(bands).toHaveLength(4);
    const { pitch } = project;
    const near = bands.find((b) => b.side === 'near')!;
    expect(near.from[1]).toBeCloseTo(pitch.cy - pitch.w / 2 - 15.2, 6);
    expect(near.to[1]).toBeCloseTo(pitch.cy - pitch.w / 2 - 8, 6);
    expect(near.to[0] - near.from[0]).toBeCloseTo(pitch.l + 10, 6);
    const left = bands.find((b) => b.side === 'left')!;
    expect(left.from[0]).toBeCloseTo(pitch.cx - pitch.l / 2 - 15.2, 6);
    expect(left.to[0]).toBeCloseTo(pitch.cx - pitch.l / 2 - 8, 6);
    expect(left.to[1] - left.from[1]).toBeCloseTo(pitch.w + 10, 6);
  });

  it('точка внутри полосы узнаётся, снаружи — нет', () => {
    const project = withStands({ behindGoals: true });
    const bands = standBands(project);
    const { pitch } = project;
    // Вдоль бровки: полоса идёт с 42-го по 49,2-й метр от оси поля.
    expect(inStand(bands, pitch.cx, pitch.cy - 45, 0)).toBe(true);
    expect(inStand(bands, pitch.cx, pitch.cy - 10, 0)).toBe(false);
    // За воротами: полоса с 60,5-го по 67,7-й метр.
    expect(inStand(bands, pitch.cx - 65, pitch.cy, 0)).toBe(true);
    expect(inStand(bands, pitch.cx - 60, pitch.cy, 0)).toBe(false);
    expect(inStand(bands, pitch.cx - 65, pitch.cy + 45, 0)).toBe(false);
    // Опору ищут с полуметровым запасом: «стоит в трибуне» — это и край полосы тоже.
    expect(inStand(bands, pitch.cx - 60.3, pitch.cy)).toBe(true);
  });

  it('тень считается от всех четырёх трибун', () => {
    const two = obstaclesOf(withStands());
    expect(two.filter((o) => o.label === 'трибуна')).toHaveLength(2);
    const four = obstaclesOf(withStands({ behindGoals: true }));
    expect(four.filter((o) => o.label === 'трибуна')).toHaveLength(4);
    // Высокая трибуна закрывает больше точек, чем низкая.
    const shaded = (patch: Partial<typeof STANDS_DEFAULT>) => {
      const project = withStands(patch);
      const r = new Solver().solve(project, activeGrid(project));
      return Array.from(r.shade ?? []).filter((v) => v > 0.02).length;
    };
    const low = { rows: 6, rise: 0.2, gap: 9 };
    const tall = { rows: 6, rise: 0.8, gap: 9 };
    expect(shaded(tall)).toBeGreaterThanOrEqual(shaded(low));
  });

  it('опора в трибуне за воротами тоже замечается', () => {
    const project = withStands({ behindGoals: true });
    const { pitch } = project;
    const mast = project.masts[0]!;
    const moved = { ...project, masts: [{ ...mast, x: pitch.cx - pitch.l / 2 - 10, y: pitch.cy }] };
    const issue = mastIssues(moved).find((i) => i.mastId === mast.id);
    expect(issue?.problems.join(' ')).toContain('стоит в трибуне');
  });
});
