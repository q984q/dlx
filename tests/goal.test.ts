import { describe, expect, it } from 'vitest';
import { fifaViews, Goal, veilRow } from '../src/core/goal';
import { emitterOf } from '../src/core/lighting';
import { aimPolicy, NORMS } from '../src/core/norms';
import type { Photometry } from '../src/core/photometry';
import type { Luminaire } from '../src/core/project';

const norm = (id: string) => NORMS.find((n) => n.id === id)!;

/** Плоская сетка 6 × 4 из значений: сумма считается так же, как в оптимизаторе. */
const plane = (value: (i: number) => number, planes = 1) => {
  const out = new Float64Array(24 * planes);
  for (let p = 0; p < planes; p++) for (let i = 0; i < 24; i++) out[p * 24 + i] = value(i);
  return out;
};

const goal = (id: string, planes = 1, policy = aimPolicy(norm(id))) =>
  new Goal({
    norm: norm(id),
    policy,
    n: 24,
    nx: 6,
    ny: 4,
    maintenance: 1,
    vertical: planes > 1,
  });

describe('цель наведения', () => {
  it('недобор средней стоит дороже, чем её перебор', () => {
    const g = goal('en-2');
    const short = g.cost(plane(() => 150), null, null, null);
    const over = g.cost(plane(() => 400), null, null, null);
    expect(short).toBeGreaterThan(over);
  });

  it('ровное поле дешевле поля с пятном', () => {
    const g = goal('en-2');
    const even = g.cost(plane(() => 230), null, null, null);
    const spot = g.cost(plane((i) => (i === 7 ? 900 : 180)), null, null, null);
    expect(spot).toBeGreaterThan(even);
  });

  it('средняя важнее равномерности: недобор средней не выкупается ровностью', () => {
    const g = goal('en-1');
    // Оба поля ровные, но одно не добирает среднюю.
    const dim = g.cost(plane(() => 300), null, null, null);
    const bright = g.cost(plane(() => 620), null, null, null);
    expect(dim).toBeGreaterThan(bright);
  });

  it('перепады между соседними точками входят в оценку', () => {
    const g = goal('uefa-c');
    const smooth = g.cost(plane((i) => 1300 + i * 3), null, null, null);
    const jumps = g.cost(plane((i) => (i % 2 === 0 ? 900 : 2200)), null, null, null);
    expect(jumps).toBeGreaterThan(smooth);
  });

  it('вертикальные плоскости считаются, когда они есть в норме', () => {
    const g = goal('kff-4', 5, { ...aimPolicy(norm('kff-4')), ev: 0 });
    const flat = new Float64Array(24 * 5);
    for (let p = 0; p < 5; p++) for (let i = 0; i < 24; i++) flat[p * 24 + i] = 1800;
    const withDark = flat.slice();
    // Четвёртая плоскость не освещена вовсе — она и должна испортить оценку.
    for (let i = 3 * 24; i < 4 * 24; i++) withDark[i] = 0;
    const a = g.cost(flat, null, null, null);
    const b = g.cost(withDark, null, null, null);
    expect(b).toBeGreaterThan(a);
  });
});

describe('слепящее действие', () => {
  /** Узкая симметричная кривая: сила света резко падает к краям. */
  const type: Photometry = {
    id: 't',
    name: 'Тест',
    source: 'test',
    power: 1000,
    flux: 100000,
    size: [0.5, 0.3, 0.1],
    c: [0, 90],
    g: [0, 5, 10, 15, 30, 60, 90],
    intensity: [
      1, 0.9, 0.5, 0.05, 0, 0, 0,
      1, 0.9, 0.5, 0.05, 0, 0, 0,
    ],
  };

  const lamp = (aimY: number): Luminaire => ({
    id: 'l',
    mastId: 'm',
    typeId: 't',
    pos: [-40, 0, 30],
    aim: [0, aimY, 0],
    roll: 0,
  });

  const views = fifaViews({ cx: 0, cy: 0, l: 105, w: 68 }, 4);

  it('прожектор, направленный на наблюдателя, слепит сильнее', () => {
    const toward = veilRow([emitterOf(lamp(2), type)], views, 1);
    const aside = veilRow([emitterOf(lamp(-30), type)], views, 1);
    const sum = (a: Float32Array) => a.reduce((x, y) => x + y, 0);
    expect(sum(toward)).toBeGreaterThan(sum(aside));
  });

  it('без калибровки слепящее действие не оценивается и не ломает счёт', () => {
    const g = goal('en-2');
    expect(Number.isFinite(g.cost(plane(() => 220), null, new Float64Array(24), null))).toBe(true);
  });
});
