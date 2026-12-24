import { describe, expect, it } from 'vitest';
import { beamFor, footprint, mastAdvice, tiltOf } from '../src/calc/aiming';
import { aimAt, rotationFrom } from '../src/calc/orientation';
import { TYPICAL } from '../src/design/library';
import type { Project } from '../src/model';
import { addMast, duplicateMast, mastFixed, masts, moveMast, moveMasts, newProject, setMastFixed } from '../src/project/edit';
import { pitchFrame, snapToFrame } from '../src/project/frame';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];

/** A football pitch with one mast, planted at a chosen point and height. */
function site(x: number, y: number, z = 25): Project {
  return addMast(newProject(105, 68, [type]), x, y, z, type, 4).project;
}

/** The row of a check by its id. */
const row = (project: Project, id: string) => mastAdvice(project, masts(project)[0].id).find((a) => a.id === id)!;

describe('где стоит опора — по правилам, а не на глаз', () => {
  it('считает угол от центра поля: 25 м на удалении 69 м — мало', () => {
    const corner = site(57.5, 39);
    const elevation = row(corner, 'elevation');
    expect(elevation.ok).toBe(false);
    expect(elevation.text).toContain('25°');
    // Для этого удаления нужно 32,4 м — та же цифра, что даёт геометрия 69,5 · tg 25°.
    const tall = site(57.5, 39, 33);
    expect(row(tall, 'elevation').ok).toBe(true);
  });

  it('не пускает опору в полосу 5 м вокруг поля', () => {
    expect(row(site(54, 0), 'band').ok).toBe(false);
    expect(row(site(60, 0), 'band').ok).toBe(true);
    expect(row(site(20, 0), 'band').text).toContain('на поле');
  });

  it('видит 10°-клин за линией ворот', () => {
    // 7,5 м за воротами: клин шириной 7,5 · tg 10° = 1,3 м от оси.
    expect(mastAdvice(site(60, 1), 0).some((a) => a.id === 'wedge')).toBe(true);
    expect(mastAdvice(site(60, 6), 0).some((a) => a.id === 'wedge')).toBe(false);
    // Перед воротами клина нет.
    expect(mastAdvice(site(40, 0), 0).some((a) => a.id === 'wedge')).toBe(false);
  });

  it('держит прицел в двух высотах и напоминает про 15 м', () => {
    expect(row(site(60, 0, 12), 'height').ok).toBe(false);
    // Программа сама не относит прицел дальше двух высот: 12 м мачта светит не дальше 24 м.
    expect(row(site(60, 0, 12), 'reach').ok).toBe(true);
    // А прицел, поставленный рукой за 100 м, проверка ловит.
    const built = site(60, 0, 12);
    const far: Project = {
      ...built,
      lums: built.lums.map((l) => ({ ...l, rot: aimAt(l.pos, l.rot, [-60, 0, 0]), auto: false })),
    };
    expect(row(far, 'reach').ok).toBe(false);
  });

  it('меряет уклон оси прибора и ловит луч, ушедший в горизонт', () => {
    const steep = site(40, 0);
    const flat: Project = {
      ...steep,
      lums: steep.lums.map((l) => ({ ...l, rot: rotationFrom({ azimuth: -90, tilt: 84, spin: 0 }) })),
    };
    expect(tiltOf(steep.lums[0])).toBeLessThan(70);
    expect(row(flat, 'tilt').ok).toBe(false);
    expect(row(steep, 'tilt').ok).toBe(true);
  });

  it('считает пятно луча и угол, которым накрывается полоса', () => {
    // ∅ = 2 · 30 · tg 20° = 21,8 м; чтобы накрыть 34 м с 30 м, нужно 59°.
    expect(footprint(40, 30)).toBeCloseTo(21.8, 1);
    expect(beamFor(34, 30)).toBeCloseTo(59.1, 1);
    expect(beamFor(68, 30)).toBeCloseTo(97.2, 1);
  });
});

describe('опора посажена на точку', () => {
  it('замок держит место и высоту, но не мешает прицелам', () => {
    const built = site(40, 0);
    const id = masts(built)[0].id;
    const planted = setMastFixed(built, id, true);
    expect(mastFixed(planted, id)).toBe(true);
    expect(masts(planted)[0].fixed).toBe(true);
    // Ни мышью, ни панелью: мачта стоит где поставлена.
    expect(moveMast(planted, id, { x: 10, y: 10 })).toBe(planted);
    expect(moveMast(planted, id, { z: 30 })).toBe(planted);
    expect(moveMasts(planted, [{ id, x: 5, y: 5 }])).toEqual(planted);
    // Замок снимается, и место снова свободно.
    const free = setMastFixed(planted, id, false);
    expect(mastFixed(free, id)).toBe(false);
    expect(masts(moveMast(free, id, { x: 10 })).find((m) => m.id === id)!.x).toBeCloseTo(10, 6);
  });

  it('связка мачт двигает свободные и обходит закреплённые', () => {
    let project = site(40, 0);
    project = addMast(project, -40, 0, 25, type, 4).project;
    const [first, second] = masts(project);
    const planted = setMastFixed(project, first.id, true);
    const moved = moveMasts(planted, [
      { id: first.id, x: 50, y: 5 },
      { id: second.id, x: -30, y: 5 },
    ]);
    expect(masts(moved).find((m) => m.id === first.id)!.x).toBeCloseTo(40, 6);
    expect(masts(moved).find((m) => m.id === second.id)!.x).toBeCloseTo(-30, 6);
  });

  it('копия и отражение закреплённой мачты стоят свободно', () => {
    const project = site(40, 0);
    const id = masts(project)[0].id;
    const planted = setMastFixed(project, id, true);
    const copy = duplicateMast(planted, id);
    expect(copy.project.lums.filter((l) => l.poleId === copy.poleId).every((l) => !l.fixed)).toBe(true);
  });

  it('ставит мачту ровно по осям повёрнутого поля, а не по осям экрана', () => {
    const project = newProject(105, 68, [type]);
    const c = Math.cos(0.3);
    const s0 = Math.sin(0.3);
    const frame = pitchFrame({
      ...project.field!,
      ax: [c, s0, 0],
      ay: [-s0, c, 0],
    });
    // Точка почти на узле сетки поля: 10,02 м вдоль и −4,97 м поперёк.
    const [wx, wy] = frame.world(10.02, -4.97);
    const [sx, sy] = snapToFrame(frame, wx, wy);
    expect(frame.local(sx, sy)[0]).toBeCloseTo(10, 9);
    expect(frame.local(sx, sy)[1]).toBeCloseTo(-5, 9);
    // Мелкий шаг Shift — 0,1 м.
    const [fx, fy] = snapToFrame(frame, wx, wy, true);
    expect(frame.local(fx, fy)[0]).toBeCloseTo(10, 9);
    expect(frame.local(fx, fy)[1]).toBeCloseTo(-5, 9);
    const [gx, gy] = snapToFrame(frame, ...frame.world(10.06, -4.93), true);
    expect(frame.local(gx, gy)[0]).toBeCloseTo(10.1, 9);
    expect(frame.local(gx, gy)[1]).toBeCloseTo(-4.9, 9);
  });
});
