import { describe, expect, test } from 'vitest';
import { aimAngles, MAX_TILT } from '../src/core/angles';
import { autoAim } from '../src/core/autoaim';
import { createProject, gridCols, mastSpots, suggestDesign, suggestHeight } from '../src/core/design';
import { Solver } from '../src/core/lighting';
import { NORMS, check } from '../src/core/norms';
import { activeGrid, type Project } from '../src/core/project';
import { FILES, load } from './files';
import library from '../src/library/luminaires.json';
import type { Photometry } from '../src/core/photometry';

const LIBRARY = library as unknown as Photometry[];
const input = { name: 'Тест', l: 60, w: 40, layout: 'sides4' as const, offset: 5, height: 15, normId: 'en-1', maintenance: 0.8 };

describe('новый проект и автоматика', () => {
  test('проект собирается из размеров поля и раскладки', () => {
    const p = createProject({ ...input, type: LIBRARY[0]!, perMast: 6 }, []);
    expect(p.masts).toHaveLength(4);
    expect(p.luminaires).toHaveLength(24);
    expect(p.pitch).toMatchObject({ l: 60, w: 40 });
    expect(p.grids.length).toBeGreaterThan(0);
    expect(activeGrid(p).rect).toMatchObject({ l: 60, w: 40 });
    const spots = mastSpots(input.layout, 60, 40, 5);
    const placed = p.masts.map((m) => [m.x, m.y]);
    for (const spot of spots) expect(placed).toContainEqual(spot);
    // Все прицелы — внутри поля, мачты выше поля не стоят.
    for (const l of p.luminaires) {
      expect(Math.abs(l.aim[0])).toBeLessThanOrEqual(30.001);
      expect(Math.abs(l.aim[1])).toBeLessThanOrEqual(20.001);
    }
    expect(p.types).toHaveLength(1);
  });

  test('раскладка прожекторов на мачте делится на равные ряды', () => {
    expect(gridCols(4)).toBe(2);
    expect(gridCols(30)).toBe(6);
    expect(gridCols(9)).toBe(3);
    for (const n of [2, 3, 4, 5, 8, 9, 12, 16, 24, 30, 40]) expect(n % gridCols(n)).toBe(0);
  });

  test('углы наведения считаются от вертикали и от оси X', () => {
    const a = aimAngles({ id: 'l', mastId: 'm', typeId: 't', pos: [0, 0, 10], aim: [10, 0, 0], roll: 0 });
    expect(a.tilt).toBeCloseTo(45, 6);
    expect(a.azimuth).toBeCloseTo(0, 6);
    expect(a.distance).toBeCloseTo(10, 6);
    const b = aimAngles({ id: 'l', mastId: 'm', typeId: 't', pos: [0, 0, 10], aim: [0, 10, 0], roll: 0 });
    expect(b.tilt).toBeCloseTo(45, 6);
    expect(b.azimuth).toBeCloseTo(90, 6);
    // Прицел в ту же точку по высоте — луч горизонтальный, это уже перебор.
    const flat = aimAngles({ id: 'l', mastId: 'm', typeId: 't', pos: [0, 0, 10], aim: [0, 10, 10], roll: 0 });
    expect(flat.tilt).toBeCloseTo(90, 6);
    expect(MAX_TILT).toBe(70);
  });

  test('автонаведение выравнивает освещённость', () => {
    const before = load(FILES.taraz);
    const grid = activeGrid(before);
    const norm = NORMS.find((n) => n.id === 'kff-4')!;
    const old = new Solver().solve(before, grid);
    let aimed: Project = before;
    for (const step of autoAim(before, grid, norm)) aimed = { ...before, luminaires: step.luminaires };
    const now = new Solver().solve(aimed, grid);
    expect(now.fifa.eh.u2).toBeGreaterThan(old.fifa.eh.u2);
    expect(now.fifa.eh.avg).toBeGreaterThan(norm.eh.avg! * 0.9);
    // Прицелы остаются на поле и выше предела наклона.
    for (const l of aimed.luminaires) expect(aimAngles(l).tilt).toBeLessThanOrEqual(MAX_TILT);
  });

  test('подбор прожекторов выполняет требования по горизонтали и слепящему действию', () => {
    const norm = NORMS.find((n) => n.id === 'en-3')!;
    const search = suggestDesign({ ...input, l: 42, w: 22, offset: 3.5, height: 12 }, norm, LIBRARY);
    let step = search.next();
    let seen = 0;
    while (!step.done) {
      expect(step.value).toBeGreaterThanOrEqual(0);
      expect(step.value).toBeLessThanOrEqual(1);
      seen++;
      step = search.next();
    }
    expect(seen).toBeGreaterThan(2);
    const choice = step.value;
    expect(choice.ok).toBe(true);
    const draft = createProject({ ...input, l: 42, w: 22, offset: 3.5, height: 12, type: choice.type, perMast: choice.perMast }, []);
    // Как и в приложении: сразу после сборки прожекторы наводятся автоматически.
    const grid = activeGrid(draft);
    let p: Project = draft;
    for (const step of autoAim(draft, grid, norm)) p = { ...draft, luminaires: step.luminaires };
    const results = new Solver().solve(p, grid);
    const failed = check(norm, results).filter((c) => c.status === 'fail' && c.id !== 'maur');
    expect(failed.map((c) => c.short)).toEqual([]);
    expect(suggestHeight('corners', 42, 22, 3.5)).toBeGreaterThanOrEqual(8);
  });
});
