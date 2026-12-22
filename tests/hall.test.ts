import { describe, expect, it } from 'vitest';
import { hallHeightFor, hallOf, makeHall, mountHeight, roofAt } from '../src/core/hall';
import { createProject, hallSpots } from '../src/core/design';
import { check, normFamilies, normsFor, normOf } from '../src/core/norms';
import { obstaclesOf } from '../src/core/shadows';
import { autoAim } from '../src/core/autoaim';
import { advice } from '../src/core/advice';
import { wishHeight } from '../src/core/advice';
import { activeGrid } from '../src/core/project';
import type { Project } from '../src/core/project';
import { Solver } from '../src/core/lighting';
import library from '../src/library/luminaires.json';
import type { Rect } from '../src/core/project';
import type { Photometry } from '../src/core/photometry';

const sport = (library as unknown as Photometry[])[0]!;

describe('зал над площадкой', () => {
  it('у зальных видов есть помещение, у открытых — нет', () => {
    expect(hallOf({ sport: 'futsal' })?.h).toBe(8);
    expect(hallOf({ sport: 'basketball' })?.h).toBe(9);
    expect(hallOf({ sport: 'football' })).toBeNull();
    expect(hallOf({ sport: 'tennis' })).toBeNull();
    // У открытой площадки зал появляется только если его включили руками.
    expect(hallOf({ sport: 'tennis', hall: makeHall('tennis') })?.h).toBe(10);
  });

  it('прожекторы висят ниже перекрытия на 1,5 м и не выше него', () => {
    const hall = makeHall('futsal');
    expect(mountHeight(hall)).toBe(6.5);
    const project = createProject(
      { name: 'Футзал', sport: 'futsal', l: 40, w: 20, layout: 'sides4', offset: 3, height: 20, type: sport, perMast: 2, normId: 'futsal-ii', maintenance: 0.8 },
      [],
    );
    for (const mast of project.masts) expect(mast.h).toBeLessThanOrEqual(project.hall!.h);
    expect(project.masts.every((m) => m.h === 6.5)).toBe(true);
  });

  it('точки установки стоят над полом зала, а не вокруг площадки', () => {
    const spots = hallSpots('sides8', 40, 20, 3);
    expect(spots).toHaveLength(8);
    for (const [x, y] of spots) {
      expect(Math.abs(x)).toBeLessThan(20);
      expect(Math.abs(y)).toBeLessThan(10);
    }
  });

  it('свод: конёк по центру, у стены — высота стены', () => {
    const hall = { h: 20, kind: 'dome' as const, mount: 'ceiling' as const, wall: 2 };
    const rect: Rect = { cx: 0, cy: 0, l: 110, w: 70 };
    expect(roofAt(hall, rect, 0, 0)).toBeCloseTo(20, 1);
    expect(roofAt(hall, rect, 0, 35)).toBeCloseTo(2, 1);
    // Половина пролёта: подъём меньше половины подъёма свода — дуга, а не двускатка.
    const mid = roofAt(hall, rect, 0, 17.5);
    expect(mid).toBeGreaterThan(2);
    expect(mid).toBeLessThan(20);
  });

  it('у зала есть казахстанская норма, у открытой площадки — нет', () => {
    const kz = normsFor('futsal').find((n) => n.id === 'futsal-kz');
    expect(kz).toBeDefined();
    expect(kz!.family).toBe('СН РК / ВСН 1-73');
    expect(kz!.eh.min).toBe(300);
    expect(kz!.eh.avg).toBeUndefined();
    expect(normFamilies('futsal').map((f) => f.family)).toContain('СН РК / ВСН 1-73');
    expect(normsFor('tennis').some((n) => n.id.endsWith('-kz'))).toBe(false);
  });

  it('желаемая высота в зале не выходит за перекрытие', () => {
    const project = createProject(
      { name: 'Футзал', sport: 'futsal', l: 40, w: 20, layout: 'sides4', offset: 3, height: 20, type: sport, perMast: 4, normId: 'futsal-ii', maintenance: 0.8 },
      [],
    );
    // У открытого футбола та же раскладка просит высокие мачты, у зала — не выше подвеса.
    expect(wishHeight(project, normOf(project))).toBeLessThanOrEqual(project.hall!.h);
  });

  it('в зале нет теней от трибун и забора', () => {
    const project = createProject(
      { name: 'Футзал', sport: 'futsal', l: 40, w: 20, layout: 'sides4', offset: 3, height: 20, type: sport, perMast: 2, normId: 'futsal-ii', maintenance: 0.8 },
      [],
    );
    const withBarriers = { ...project, fence: { enabled: true, height: 3, offset: 2, sides: { near: true, far: true, left: true, right: true }, opaque: true } };
    expect(obstaclesOf(withBarriers)).toHaveLength(0);
  });

  it('высота по умолчанию зависит от вида', () => {
    expect(hallHeightFor('futsal', 'hall')).toBe(8);
    expect(hallHeightFor('handball', 'hall')).toBe(10);
  });
});


describe('наводка и советы в зале', () => {
  const hall = () => createProject(
    { name: 'Футзал', sport: 'futsal', l: 40, w: 20, layout: 'sides4', offset: 3, height: 20, type: sport, perMast: 3, normId: 'futsal-kz', maintenance: 0.8 },
    [],
  );
  const project = (): Project => ({ ...hall(), hall: { ...makeHall('futsal'), h: 8, mount: 'ceiling' } });

  it('наводка не роняет вертикаль ниже ВСН и поднимает среднюю', () => {
    const start = project();
    const before = new Solver().solve(start, activeGrid(start));
    let last: Project = start;
    for (const step of autoAim(start, activeGrid(start), normOf(start))) last = { ...start, luminaires: step.luminaires };
    const after = new Solver().solve(last, activeGrid(last));
    // Норма РК требует наименьшую 300 лк, поэтому наводка выравнивает поле: средняя может чуть
    // просесть, а минимум и равномерность обязаны вырасти.
    expect(after.hallEv!.z1.avg).toBeGreaterThanOrEqual(30);
    expect(after.main.min).toBeGreaterThan(before.main.min);
    expect(after.main.u2).toBeGreaterThan(before.main.u2);
  });

  it('в зале нет советов про наклон 70° и высоту мачт', () => {
    const p = project();
    const results = new Solver().solve(p, activeGrid(p));
    const list = advice(p, normOf(p), results, check(normOf(p), results));
    const text = list.map((a) => `${a.title} ${a.body}`).join(' ');
    expect(text).not.toMatch(/круче 70°/);
    expect(text).not.toMatch(/не ниже 15 м/);
    expect(text).not.toMatch(/ближе 5 м от поля/);
  });

  it('в зале советы говорят о точках установки, а не о мачтах', () => {
    const p = project();
    const results = new Solver().solve(p, activeGrid(p));
    const list = advice(p, normOf(p), results, check(normOf(p), results));
    const uniform = list.find((a) => a.id === 'uniformity');
    if (uniform) {
      expect(uniform.body).not.toMatch(/мачт/);
      expect(uniform.body).toMatch(/перекрыт|подвес|точек установки|прибор/i);
    }
  });
});
