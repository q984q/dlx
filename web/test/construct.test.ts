import { describe, expect, it } from 'vitest';
import { stats } from '../src/calc/illuminance';
import { lightFigures } from '../src/calc/figures';
import { standardFor } from '../src/calc/standards';
import { mainGrid, planeValues } from '../src/calc/planes';
import { masts } from '../src/project/edit';
import { bestOption, buildPitch, buildRoom, defaultPitch, defaultRoom, estimate, heightAdvice, lampAdvice, mastPoints, normFigures, pitchBase, pitchRequest, projectFromOption, roomFit } from '../src/project/construct';
import { checkStandard } from '../src/calc/check';
import { figuresFor } from '../src/calc/figures';
import { TYPICAL } from '../src/design/library';
import { design } from '../src/design/design';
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

describe('подбор прицелов для мачт конструктора', () => {
  it('строит проект, который проходит норму, а не просто «светит»', () => {
    // Класс III футбола, четыре мачты по углам — тот случай, где расстановка «по зонам» даёт пятна.
    const plan = { ...defaultPitch('football'), standard: 'en-football-3', scheme: 'corners' as const, masts: 4, perMast: 6 };
    const base = pitchBase(plan);
    const options = design(pitchRequest(base, plan));
    const best = bestOption(options);
    expect(best, 'подбор не вернул ни одного варианта').toBeTruthy();
    expect(best!.ok).toBe(true);
    const project = projectFromOption(base, best!, plan);
    expect(project.lums.length).toBe(best!.lums.length);
    expect(project.standard).toBe('en-football-3');
    expect(project.warnings).toEqual([]);
    // Расчёт по готовому проекту подтверждает норму: средняя не ниже 75 лк.
    const figures = lightFigures(project, standardFor(plan.standard));
    expect(figures?.eh?.avg ?? 0).toBeGreaterThanOrEqual(75);
  }, 120_000);

  it('на малой площадке хватает четырёх мачт, и это тоже проходит', () => {
    const plan = { ...defaultPitch('volleyball'), scheme: 'corners' as const, masts: 4 };
    const base = pitchBase(plan);
    const best = bestOption(design(pitchRequest(base, plan)));
    expect(best?.ok).toBe(true);
    const project = projectFromOption(base, best!, plan);
    const values = stats(planeValues(project, mainGrid(project)!));
    expect(values.avg).toBeGreaterThan(200);
  }, 120_000);

  it('заготовка площадки несёт забор и норму, но не мачты', () => {
    const base = pitchBase({ ...defaultPitch('football'), fence: 3 });
    expect(base.lums).toEqual([]);
    expect(base.fence).toEqual({ height: 3, distance: 6 });
    expect(base.marking).toBe('football');
    expect(base.standard).toBe('en-football-2');
  });
});

describe('конструктор помещения считает по норме, а не по шагу', () => {
  const office = TYPICAL.find((t) => t.id === 'indoor-36')!;
  const room = { length: 12, width: 8, height: 3.2, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 };

  it('офис 12 × 8 на 500 лк получает не восемь панелей, а тридцать с лишним', () => {
    const fit = roomFit(room, 'in-office', office);
    expect(fit.total).toBeGreaterThanOrEqual(28);
    expect(fit.cols * fit.rows).toBeGreaterThanOrEqual(28);
    // Раскладка повторяет пропорции комнаты: длина 12 против ширины 8.
    expect(fit.cols).toBeGreaterThan(fit.rows);
  });

  it('и такой проект проходит среднюю и равномерность нормы', () => {
    const project = buildRoom({ room, standard: 'in-office', ...roomFit(room, 'in-office', office), type: office });
    const std = standardFor('in-office')!;
    const checks = checkStandard(std, figuresFor(project, std, 0.2));
    expect(checks.find((c) => c.id === 'eh-avg')?.ok).toBe(true);
    expect(checks.find((c) => c.id === 'eh-u2')?.ok).toBe(true);
  });
});
