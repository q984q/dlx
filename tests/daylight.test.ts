import { describe, expect, it } from 'vitest';
import library from '../src/library/luminaires.json';
import { daylightOf, KEO_ZONE, HALL_SHARE, VERTICAL_OF_HORIZONTAL, windowsOf } from '../src/core/daylight';
import { createProject } from '../src/core/design';
import { makeHall } from '../src/core/hall';
import { Solver } from '../src/core/lighting';
import { check, normOf } from '../src/core/norms';
import type { Photometry } from '../src/core/photometry';
import { indirectOf, surfacesOf, RHO } from '../src/core/reflection';
import { activeGrid } from '../src/core/project';
import type { Project } from '../src/core/project';

const LIBRARY = library as unknown as Photometry[];
const type = LIBRARY[0]!;

const futsal = (patch: Partial<Project> = {}): Project => ({
  ...createProject(
    {
      name: 'Футзал школы',
      sport: 'futsal',
      l: 40,
      w: 20,
      layout: 'sides4',
      offset: 3,
      height: 20,
      type,
      perMast: 4,
      normId: 'futsal-kz',
      maintenance: 0.8,
    },
    LIBRARY,
  ),
  ...patch,
});

describe('переотражённый свет', () => {
  it('площади поверхностей зала считаются по оболочке', () => {
    // Пол зала — освещаемая территория: площадка плюс полоса вокруг неё.
    const g = futsal().ground;
    const s = surfacesOf(futsal())!;
    expect(s.floor).toBeCloseTo(g.l * g.w, 5);
    expect(s.walls).toBeCloseTo(2 * (g.l + g.w) * 8, 5);
    expect(s.rho).toBeGreaterThan(RHO.floor);
    expect(s.rho).toBeLessThan(RHO.ceiling);
  });

  it('у открытой площадки переотражения нет', () => {
    const open = { ...futsal(), hall: undefined, sport: 'football' } as Project;
    expect(surfacesOf(open)).toBeNull();
  });

  it('добавка растёт с потоком и падает с площадью помещения', () => {
    const project = futsal();
    const small = indirectOf(project, 240_000, 500)!;
    const big = indirectOf(project, 480_000, 500)!;
    expect(big.horizontal).toBeCloseTo(small.horizontal * 2, 5);
    expect(big.vertical).toBeCloseTo(big.horizontal * 0.5, 5);
    // Тот же поток в зале вдвое больше — добавка меньше.
    const wide = indirectOf({ ...project, ground: { ...project.ground, l: 80, w: 40 } }, 240_000, 500)!;
    expect(wide.horizontal).toBeLessThan(small.horizontal);
  });

  it('в расчёте добавка включается только по галочке', () => {
    const solver = new Solver();
    const off = solver.solve(futsal(), activeGrid(futsal()));
    expect(off.indirect ?? null).toBeNull();
    const on = futsal({ reflect: true });
    const lit = solver.solve(on, activeGrid(on));
    expect(lit.indirect?.horizontal ?? 0).toBeGreaterThan(0);
    expect(lit.main.avg).toBeGreaterThan(off.main.avg);
  });
});

describe('дневной свет (КЕО)', () => {
  it('окна собираются по стенам зала и подрезаются перекрытием', () => {
    const w = windowsOf(futsal());
    expect(w.length).toBe(2);
    for (const win of w) expect(win.b[2]).toBeGreaterThan(win.a[2]);
    const dark = futsal({ hall: { ...makeHall('futsal'), windows: { sides: { near: false, far: false, left: false, right: false }, sill: 1, top: 4 } } });
    expect(windowsOf(dark)).toHaveLength(0);
    expect(daylightOf(dark)).toBeNull();
  });

  it('КЕО положительный, у окна светлее, чем в середине', () => {
    const day = daylightOf(futsal(), '3')!;
    expect(day.avg).toBeGreaterThan(0);
    expect(day.min).toBeGreaterThan(0);
    expect(day.max).toBeGreaterThan(day.min);
    expect(day.sky).toBeGreaterThan(0);
    expect(day.reflected).toBeGreaterThan(0);
    const nearWall = day.points.filter((p) => Math.abs(p[1]) > 8);
    const middle = day.points.filter((p) => Math.abs(p[1]) < 2);
    const mean = (rows: [number, number, number][]) => rows.reduce((s, p) => s + p[2], 0) / rows.length;
    expect(mean(nearWall)).toBeGreaterThan(mean(middle));
  });

  it('чем больше остекление, тем выше КЕО', () => {
    const narrow = daylightOf(futsal(), '3')!;
    const tall = futsal({ hall: { ...makeHall('futsal'), windows: { sides: { near: true, far: true, left: true, right: true }, sill: 1, top: 6 } } });
    const wide = daylightOf(tall, '3')!;
    expect(wide.glass).toBeGreaterThan(narrow.glass);
    expect(wide.avg).toBeGreaterThan(narrow.avg);
  });

  it('отражённая составляющая не завышена: при окне во всю стену она меньше прямой', () => {
    const day = daylightOf(futsal(), '3')!;
    // Известное отношение Eв/Eнару для неба МКО — 0,396; без него отражения выходят вдвое больше.
    expect(VERTICAL_OF_HORIZONTAL).toBeCloseTo(0.396, 3);
    expect(day.reflected).toBeLessThan(day.sky);
  });

  it('ориентир считается от пояса светового климата', () => {
    const z1 = daylightOf(futsal(), '1')!;
    const z3 = daylightOf(futsal(), '3')!;
    expect(z1.need).toBeCloseTo(KEO_ZONE['1']! * HALL_SHARE, 5);
    expect(z3.need).toBeCloseTo(KEO_ZONE['3']! * HALL_SHARE, 5);
    expect(z1.need).toBeGreaterThan(z3.need);
  });
});

describe('манеж 110 × 70 × 20 (как Air dome)', () => {
  it('модель держит габарит купола и ставит прожекторы под свод', () => {
    const dome = createProject(
      {
        name: 'Air dome',
        sport: 'football',
        l: 110,
        w: 70,
        layout: 'sides4',
        offset: 12,
        height: 20,
        type,
        perMast: 12,
        normId: 'fifa',
        maintenance: 0.8,
        hall: { ...makeHall('football'), kind: 'dome', h: 20, mount: 'ceiling' },
      },
      LIBRARY,
    );
    const results = new Solver().solve(dome, activeGrid(dome));
    expect(dome.masts.length).toBe(4);
    // Подвес — на 1,5 м ниже конька, все прожекторы ниже оболочки.
    expect(Math.max(...dome.masts.map((m) => m.h))).toBeLessThanOrEqual(18.5);
    expect(dome.luminaires.every((l) => l.pos[2] < 20)).toBe(true);
    expect(results.main.avg).toBeGreaterThan(0);
    // КЕО такого манежа: лента остекления по длинным стенам даёт единицы процентов.
    const day = daylightOf(dome, '3')!;
    expect(day.avg).toBeGreaterThan(0.5);
  });
});

describe('вертикаль зала по ВСН 1-73', () => {
  it('считается на 1 и 5 м и проверяется нормой РК', () => {
    const project = futsal();
    const results = new Solver().solve(project, activeGrid(project));
    expect(results.hallEv?.z1.avg ?? 0).toBeGreaterThan(0);
    expect(results.hallEv?.z5.avg ?? 0).toBeGreaterThan(0);
    // Прожекторы на 6,5 м: на высоте 5 м вертикаль выше, чем у пола.
    expect(results.hallEv?.z5.avg ?? 0).toBeGreaterThan(results.hallEv?.z1.avg ?? 0);
    const norms = check(normOf(project), results);
    const vertical = norms.filter((c) => c.group === 'Вертикальная освещённость');
    expect(vertical.map((c) => c.id)).toEqual(['evhall1', 'evhall5']);
    expect(vertical.every((c) => c.limit === 30)).toBe(true);
  });

  it('у открытого поля вертикалей зала нет', () => {
    const open = { ...futsal(), sport: 'football', hall: undefined } as Project;
    const results = new Solver().solve(open, activeGrid(open));
    expect(results.hallEv).toBeUndefined();
  });
});
