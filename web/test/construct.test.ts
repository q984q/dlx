import { describe, expect, it } from 'vitest';
import { stats } from '../src/calc/illuminance';
import { mainGrid, planeValues } from '../src/calc/planes';
import { masts } from '../src/project/edit';
import { buildPitch, buildRoom, defaultPitch, defaultRoom, estimate, heightAdvice, lampAdvice, mastPoints, normFigures } from '../src/project/construct';
import { DEFAULT_ROOM } from '../src/calc/indoor';

const round = (v: number) => Math.round(v * 100) / 100;

describe('конструктор площадки', () => {
  it('берёт размеры, норму и покрытие у вида спорта', () => {
    const plan = defaultPitch('volleyball');
    expect([plan.length, plan.width]).toEqual([18, 9]);
    expect(plan.standard).toBe('en-volleyball-2');
    expect(plan.surface).toBe('tartan');
    const figures = normFigures(plan);
    // EN 12193, волейбол: класс II — 300 лк и U0 0,60 (0,70 — только у бадминтона).
    expect(figures.lx).toBe(300);
    expect(figures.u0).toBe(0.6);
  });

  it('ставит столько мачт и прожекторов, сколько попросили, и наводит их сами', () => {
    const plan = { ...defaultPitch('football'), masts: 4, perMast: 3, height: 20, runoff: 6, scheme: 'sides' as const, fence: 2 };
    const project = buildPitch(plan);
    const poles = masts(project);
    expect(poles).toHaveLength(4);
    expect(project.lums).toHaveLength(12);
    // Опоры стоят вдоль боковых линий, в 6 м за кромкой: y = ±(68/2 + 6).
    expect(poles.every((m) => Math.abs(Math.abs(m.y) - 40) < 0.01)).toBe(true);
    expect(poles.every((m) => Math.abs(m.x) < 52.5)).toBe(true);
    expect(poles.every((m) => Math.abs(m.z - 20) < 0.01)).toBe(true);
    // У каждого прожектора свой прицел: addMast режет поле между опорами.
    expect(project.lums.every((l) => l.rot.some((row) => row.some((v) => v !== 0)))).toBe(true);
    expect(project.standard).toBe('en-football-2');
    expect(project.marking).toBe('football');
    expect(project.fence).toEqual({ height: 2, distance: 6 });
  });

  it('даёт поле с забором и без него', () => {
    const withFence = buildPitch({ ...defaultPitch('football'), fence: 4 });
    expect(withFence.fence).toEqual({ height: 4, distance: 6 });
    const without = buildPitch({ ...defaultPitch('football'), fence: 0 });
    expect(without.fence).toBeUndefined();
  });

  it('подбирает высоту опор и число прожекторов по правилу, а не наугад', () => {
    // Площадка 40 × 20, четыре мачты по углам с выносом 2 м: от мачты (22, 12) до центра —
    // 25,1 м, по правилу 25° это 12 м.
    const plan = { ...defaultPitch('futsal'), masts: 4, perMast: 1, height: 6, scheme: 'corners' as const, runoff: 2 };
    expect(heightAdvice(plan)).toBe(12);
    // Мачты выносят дальше — они должны быть выше.
    expect(heightAdvice({ ...plan, runoff: 8 })).toBeGreaterThan(12);
    // Футбольное поле ниже 15 м не ставится, даже если угол позволяет.
    expect(heightAdvice({ ...defaultPitch('football'), scheme: 'sides' as const, masts: 4, runoff: 6 })).toBeGreaterThanOrEqual(15);
    const lamps = lampAdvice(plan);
    expect(lamps).toBeGreaterThanOrEqual(1);
    const total = estimate({ ...plan, perMast: lamps });
    expect(total.count).toBe(4 * lamps);
    expect(total.lux).toBeGreaterThan(0);
  });

  it('освещает площадку: расчёт по готовому проекту даёт свет, а не нули', () => {
    const plan = { ...defaultPitch('basketball'), masts: 4, perMast: 4, height: 12, runoff: 4 };
    const project = buildPitch(plan);
    const grid = mainGrid(project)!;
    const values = planeValues(project, grid);
    const result = stats(values);
    expect(result.avg).toBeGreaterThan(0);
    expect(result.max).toBeGreaterThan(result.min);
  });

  it('расставляет мачты по схеме: по углам — четыре точки за углами поля', () => {
    const plan = { ...defaultPitch('futsal'), scheme: 'corners' as const, masts: 4, runoff: 2, height: 10 };
    const points = mastPoints(plan);
    expect(points).toHaveLength(4);
    const [x0, x1] = [Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x))];
    expect(round(x1)).toBe(22); // 40/2 + 2
    expect(round(x0)).toBe(-22);
    expect(points.every((p) => Math.abs(Math.abs(p.y) - 12) < 0.01)).toBe(true); // 20/2 + 2
  });
});

describe('конструктор помещения', () => {
  it('ставит ряды светильников и норму помещения', () => {
    const room = { ...DEFAULT_ROOM, length: 12, width: 8, height: 3.2, plane: 0.8 };
    const plan = defaultRoom(room, 'in-office');
    expect(plan.cols).toBeGreaterThan(0);
    expect(plan.rows).toBeGreaterThan(0);
    const project = buildRoom({ ...plan, cols: 4, rows: 3, height: 3.1 });
    expect(project.lums).toHaveLength(12);
    expect(project.standard).toBe('in-office');
    expect(project.room?.height).toBe(3.2);
    // Светильники висят над полом на заданной высоте, внутри комнаты.
    expect(project.lums.every((l) => Math.abs(l.pos[2] - 3.1) < 0.01)).toBe(true);
    expect(project.lums.every((l) => Math.abs(l.pos[0]) < 6.01)).toBe(true);
    const grid = mainGrid(project)!;
    const values = stats(planeValues(project, grid));
    expect(values.avg).toBeGreaterThan(0);
    expect(values.min).toBeGreaterThan(0);
  });
});
