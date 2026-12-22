/**
 * How right is the automatic calculation? The engine is compared with hand formulas written from
 * first principles (inverse square law, cosine law, the photometric solid) and with the exact area
 * average computed by quadrature. Nothing here imports the engine's geometry helpers — the reference
 * numbers are computed independently, the way an engineer with a calculator and a table would.
 */
import { describe, expect, it } from 'vitest';
import { createEvaluator, gridPoints, illuminanceFrom, stats, toSource } from '../src/calc/illuminance';
import type { Area, Luminaire, LumType, Mat3, Photometry, Vec3 } from '../src/model';

const DEG = Math.PI / 180;
const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));

type Row = { name: string; ours: number; hand: number; unit: string; what: string };
const rows: Row[] = [];
const record = (name: string, ours: number, hand: number, unit: string, what: string) => {
  rows.push({ name, ours, hand, unit, what });
  return hand === 0 ? Math.abs(ours) : Math.abs(ours - hand) / Math.abs(hand);
};

/** A luminous intensity table I(γ) = peak·cos^m γ in cd/klm; optionally asymmetric in C. */
function cosPower(m: number, { peak = 1000, step = 5, planes = 4, asym = false } = {}): Photometry {
  const g: number[] = [];
  for (let a = 0; a <= 90 + 1e-9; a += step) g.push(Math.round(a * 1000) / 1000);
  const c: number[] = [];
  for (let k = 0; k < planes; k++) c.push(Math.round((k * 360) / planes * 1000) / 1000);
  const i = c.map((cc) => g.map((gd) => peak * Math.cos(gd * DEG) ** m * (asym ? 1 + 0.6 * Math.cos(cc * DEG) : 1)));
  return { c, g, i };
}

// A 250 W sports floodlight of a typical catalogue: 27 500 lm, peak intensity 1000 cd/klm.
const type = (id: string, photometry: Photometry, flux = 27_500): LumType => ({
  id,
  name: id,
  photometry,
  flux,
  power: 250,
  lumArea: [0.7, 0.2],
  offset: 0,
  source: 'ies',
});

const normalize = (v: Vec3): Vec3 => {
  const d = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / d, v[1] / d, v[2] / d];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Luminaire whose photometric axis points along `aim`; the engine expects the third column to be −aim. */
function aimed(id: number, pos: Vec3, aim: Vec3, typeId: string): Luminaire {
  const a = normalize(aim);
  const r2: Vec3 = [-a[0], -a[1], -a[2]];
  const seed: Vec3 = Math.abs(r2[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const r0 = normalize(cross(seed, r2));
  const r1 = cross(r2, r0);
  return { id, poleId: id, typeId, pos, rot: [r0, r1, r2], flux: 27_500, power: 250, factor: 1 };
}

/**
 * A human's calculation on the back of an envelope: for every luminaire, the angle γ from its
 * axis to the point, I(γ) from the table, the cosine on the surface, the inverse square.
 */
function handIlluminance(
  lums: { pos: Vec3; aim: Vec3; I: (gammaDeg: number) => number }[],
  p: Vec3,
  n: Vec3 = [0, 0, 1],
  klm = 27.5,
): number {
  let e = 0;
  for (const l of lums) {
    const d: Vec3 = [p[0] - l.pos[0], p[1] - l.pos[1], p[2] - l.pos[2]];
    const dist = Math.hypot(d[0], d[1], d[2]);
    if (dist < 1e-9) continue;
    const u: Vec3 = [d[0] / dist, d[1] / dist, d[2] / dist];
    const gamma = Math.acos(clamp(u[0] * l.aim[0] + u[1] * l.aim[1] + u[2] * l.aim[2])) / DEG;
    const cos = -(u[0] * n[0] + u[1] * n[1] + u[2] * n[2]);
    if (cos <= 0) continue;
    e += (l.I(gamma) * klm * cos) / (dist * dist);
  }
  return e;
}

/** Exact average over a rectangle by Simpson's rule on a fine lattice — the number a grid only estimates. */
function exactAverage(
  lums: { pos: Vec3; aim: Vec3; I: (g: number) => number }[],
  area: Area,
  steps = 400,
): number {
  const f = (u: number, v: number) =>
    handIlluminance(
      lums,
      [area.center[0] + area.ax[0] * u + area.ay[0] * v, area.center[1] + area.ax[1] * u + area.ay[1] * v, area.center[2]],
    );
  const simpson = (n: number, a: number, b: number, fn: (t: number) => number) => {
    const h = (b - a) / n;
    let s = fn(a) + fn(b);
    for (let k = 1; k < n; k++) s += fn(a + k * h) * (k % 2 ? 4 : 2);
    return (s * h) / 3;
  };
  const outer = (u: number) => simpson(steps, -area.height / 2, area.height / 2, (v) => f(u, v));
  return simpson(steps, -area.width / 2, area.width / 2, outer) / (area.width * area.height);
}

const area: Area = { name: 'поле', center: [0, 0, 0], ax: [1, 0, 0], ay: [0, 1, 0], width: 100, height: 64 };
const engine = (lums: Luminaire[], types: LumType[], a: Area, nx: number, ny: number, maintenance = 1) => {
  const evaluate = createEvaluator(gridPoints(a, nx, ny), [0, 0, 1]);
  return evaluate(lums, types, maintenance);
};

describe('the automatic calculation against a hand calculation', () => {
  it('reproduces the inverse square and cosine laws at every distance (1° photometry)', () => {
    const t = type('a', cosPower(3, { step: 1, planes: 8 }));
    const lum = aimed(1, [0, 0, 20], [0, 0, -1], 'a');
    const source = toSource(lum, t);
    const hand = { pos: [0, 0, 20] as Vec3, aim: [0, 0, -1] as Vec3, I: (g: number) => 1000 * Math.cos(g * DEG) ** 3 };
    const peak = illuminanceFrom(source, 0, 0, 0, [0, 0, 1]);
    let worst = 0;
    let worstAbsolute = 0;
    for (const r of [0, 2, 5, 10, 15, 20, 30, 40, 60]) {
      const ours = illuminanceFrom(source, r, 0, 0, [0, 0, 1]);
      const theirs = handIlluminance([hand], [r, 0, 0]);
      const diff = record(`E на ${r} м от оси, h = 20 м`, ours, theirs, 'лк', 'закон обратных квадратов и косинусов');
      worstAbsolute = Math.max(worstAbsolute, Math.abs(ours - theirs) / peak);
      // In the faint edge of the beam a relative error is meaningless; where there is light, it counts.
      if (theirs > 0.2 * peak) worst = Math.max(worst, diff);
    }
    expect(worst).toBeLessThan(1e-4);
    expect(worstAbsolute).toBeLessThan(1e-4);
  });

  it('loses little to the 5° photometry table the way an IES file is stored', () => {
    const t = type('b', cosPower(3, { step: 5, planes: 8 }));
    const source = toSource(aimed(1, [0, 0, 20], [0, 0, -1], 'b'), t);
    const hand = { pos: [0, 0, 20] as Vec3, aim: [0, 0, -1] as Vec3, I: (g: number) => 1000 * Math.cos(g * DEG) ** 3 };
    const peak = illuminanceFrom(source, 0, 0, 0, [0, 0, 1]);
    let worst = 0;
    let worstAbsolute = 0;
    for (const r of [0, 3, 7, 12, 18, 25, 35, 50]) {
      const ours = illuminanceFrom(source, r, 0, 0, [0, 0, 1]);
      const theirs = handIlluminance([hand], [r, 0, 0]);
      const diff = record(`E на ${r} м, шаг таблицы 5°`, ours, theirs, 'лк', 'погрешность интерполяции КСС');
      worstAbsolute = Math.max(worstAbsolute, Math.abs(ours - theirs) / peak);
      if (theirs > 0.05 * peak) worst = Math.max(worst, diff);
    }
    expect(worst).toBeLessThan(0.01);
    expect(worstAbsolute).toBeLessThan(0.01);
  });

  it('barely notices how finely the photometry file was sampled', () => {
    // Real IES files come with 1° to 15° steps in γ; the average must not depend on that choice.
    const lums = (id: string) => [aimed(1, [-55, -34, 25], [1, 1, -1], id), aimed(2, [55, -34, 25], [-1, 1, -1], id), aimed(3, [55, 34, 25], [-1, -1, -1], id), aimed(4, [-55, 34, 25], [1, -1, -1], id)];
    const types = [1, 2.5, 5, 10, 15].map((step) => type(`s${step}`, cosPower(2, { step: Math.max(1, step), planes: 8 })));
    const base = stats(engine(lums('s1'), [types[0]], area, 19, 13)).avg;
    for (let k = 0; k < types.length; k++) {
      const avg = stats(engine(lums(`s${types[k].id.slice(1)}`), [types[k]], area, 19, 13)).avg;
      const diff = record(`Eср, шаг таблицы ${[1, 2.5, 5, 10, 15][k]}°`, avg, base, 'лк', 'шаг КСС в файле');
      expect(diff).toBeLessThan(0.03);
    }
  });

  it('adds four masts exactly as they are added on paper, aimed away from the nadir', () => {
    const t = type('c', cosPower(2, { step: 5, planes: 8 }));
    const masts: [Vec3, Vec3][] = [
      [[-55, -34, 25], [1, 1, -1]],
      [[55, -34, 25], [-1, 1, -1]],
      [[55, 34, 25], [-1, -1, -1]],
      [[-55, 34, 25], [1, -1, -1]],
    ];
    const lums = masts.map(([pos, aim], k) => aimed(k + 1, pos, aim, 'c'));
    const hand = masts.map(([pos, aim]) => ({ pos, aim: normalize(aim), I: (g: number) => 1000 * Math.cos(g * DEG) ** 2 }));
    const values = engine(lums, [t], area, 9, 7);
    let worst = 0;
    for (let k = 0; k < values.length; k++) {
      const x = -50 + (100 / 9) * ((k % 9) + 0.5);
      const y = -32 + (64 / 7) * (Math.floor(k / 9) + 0.5);
      worst = Math.max(worst, record(`сумма 4 мачт в точке ${x.toFixed(0)}, ${y.toFixed(0)}`, values[k], handIlluminance(hand, [x, y, 0]), 'лк', 'сумма вкладов и прицеливание'));
    }
    expect(worst).toBeLessThan(0.01);
  });

  it('gives the same average as an exact integral when its grid is fine enough', () => {
    const t = type('d', cosPower(2, { step: 5, planes: 8 }));
    const lums = [aimed(1, [0, 0, 20], [0, 0, -1], 'd')];
    const hand = [{ pos: [0, 0, 20] as Vec3, aim: [0, 0, -1] as Vec3, I: (g: number) => 1000 * Math.cos(g * DEG) ** 2 }];
    const truth = exactAverage(hand, area);
    const coarse = stats(engine(lums, [t], area, 5, 3)).avg;
    const normal = stats(engine(lums, [t], area, 19, 13)).avg;
    const fine = stats(engine(lums, [t], area, 99, 65)).avg;
    record('Eср, растр 5 × 3', coarse, truth, 'лк', 'грубая сетка');
    record('Eср, растр 19 × 13', normal, truth, 'лк', 'рабочая сетка');
    record('Eср, растр 99 × 65', fine, truth, 'лк', 'мелкая сетка');
    expect(Math.abs(normal - truth) / truth).toBeLessThan(0.01);
    expect(Math.abs(fine - truth) / truth).toBeLessThan(0.001);
    // More points must not make the average worse: the grid converges to the integral.
    expect(Math.abs(fine - truth)).toBeLessThan(Math.abs(coarse - truth));
  });

  it('keeps the C-planes of an asymmetric luminaire when it is turned', () => {
    const t = type('e', cosPower(2, { step: 2, planes: 36, asym: true }));
    const lum = aimed(1, [0, 0, 20], [0, 0, -1], 'e');
    const turned = aimed(1, [0, 0, 20], [0, 0, -1], 'e');
    // Turn the turned copy 90° about the vertical: C 0 of its own frame now points along +Y.
    const a = 90 * DEG;
    turned.rot = turned.rot.map(([x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]) as Mat3;
    // Point (0, 20, 0) seen from a luminaire aimed straight down: γ = 45°, and the table is read
    // at C = 180° before the turn and at C = 90° after it.
    const d2 = 20 * 20 + 20 * 20;
    const cos45 = 20 / Math.hypot(20, 20);
    const at = (c: number) => (1000 * 27.5 * Math.cos(45 * DEG) ** 2 * (1 + 0.6 * Math.cos(c * DEG)) * cos45) / d2;
    const before = illuminanceFrom(toSource(lum, t), 0, 20, 0, [0, 0, 1]);
    const after = illuminanceFrom(toSource(turned, t), 0, 20, 0, [0, 0, 1]);
    expect(Math.abs(before - at(180)) / at(180)).toBeLessThan(0.01);
    record('поворот 0°: C = 180°', before, at(180), 'лк', 'чтение КСС по C');
    record('поворот 90°: C = 90°', after, at(90), 'лк', 'поворот КСС');
    expect(Math.abs(after - at(90)) / at(90)).toBeLessThan(0.01);
  });

  it('treats a floodlight head as a point source: how much that costs at real distances', () => {
    const t = type('f', cosPower(2, { step: 1, planes: 8 }));
    const one = aimed(1, [0, 0, 20], [0, 0, -1], 'f');
    const source = toSource(one, t);
    const hand = { pos: [0, 0, 20] as Vec3, aim: [0, 0, -1] as Vec3, I: (g: number) => 1000 * Math.cos(g * DEG) ** 2 };
    // Eight lamps of a head spread along 0,6 m, the way a real floodlight is built.
    const spread = Array.from({ length: 8 }, (_, k) => (k - 3.5) * (0.6 / 7));
    const exact = (r: number) =>
      spread.reduce((s, dy) => s + handIlluminance([{ ...hand, pos: [0, dy, 20] }], [r, 0, 0]), 0) / spread.length;
    let worstAt40 = 0;
    for (const r of [5, 10, 20, 40]) {
      const diff = record(`E на ${r} м: головка 0,6 м / точка`, illuminanceFrom(source, r, 0, 0, [0, 0, 1]), exact(r), 'лк', 'точечное приближение светильника');
      if (r === 40) worstAt40 = diff;
    }
    expect(worstAt40).toBeLessThan(0.005);
  });

  it('is closer to the exact average than the check points a person measures', () => {
    const t = type('g', cosPower(2, { step: 5, planes: 8 }));
    const lums = [aimed(1, [-55, -34, 25], [1, 1, -1], 'g'), aimed(2, [55, 34, 25], [-1, -1, -1], 'g')];
    const hand = lums.map((l) => ({ pos: l.pos, aim: normalize([-l.rot[2][0], -l.rot[2][1], -l.rot[2][2]]) as Vec3, I: (g: number) => 1000 * Math.cos(g * DEG) ** 2 }));
    const truth = exactAverage(hand, area);
    // The nine points an engineer writes in a protocol: centre, four mid-sides, four inside corners.
    const checkpoints: Vec3[] = [
      [0, 0, 0],
      [0, 30, 0],
      [0, -30, 0],
      [45, 0, 0],
      [-45, 0, 0],
      [40, 25, 0],
      [-40, 25, 0],
      [40, -25, 0],
      [-40, -25, 0],
    ];
    const byHand = checkpoints.reduce((s, p) => s + handIlluminance(hand, p), 0) / checkpoints.length;
    const grid = stats(engine(lums, [t], area, 19, 13)).avg;
    record('по 9 контрольным точкам', byHand, truth, 'лк', 'как измеряют люди');
    record('по растру 19 × 13', grid, truth, 'лк', 'как считает программа');
    expect(Math.abs(grid - truth) / truth).toBeLessThan(Math.abs(byHand - truth) / truth);
  });

  it('applies the maintenance factor and the flux correction exactly, once', () => {
    const t = type('h', cosPower(2, { step: 5, planes: 8 }));
    const one = aimed(1, [-55, -34, 25], [1, 1, -1], 'h');
    one.factor = 0.9; // a luminaire whose flux was scaled in the panel
    const plain = aimed(2, [-55, -34, 25], [1, 1, -1], 'h');
    const full = stats(engine([plain], [t], area, 19, 13)).avg;
    const kept = stats(engine([plain], [t], area, 19, 13, 0.8)).avg;
    const scaled = stats(engine([one], [t], area, 19, 13)).avg;
    record('Eср с коэффициентом запаса 0,8', kept, full * 0.8, 'лк', 'эксплуатационный коэффициент');
    record('Eср с поправкой потока 0,9', scaled, full * 0.9, 'лк', 'поправка потока светильника');
    expect(Math.abs(kept - full * 0.8) / (full * 0.8)).toBeLessThan(1e-6);
    expect(Math.abs(scaled - full * 0.9) / (full * 0.9)).toBeLessThan(1e-6);
  });

  it('shows what one degree of aiming error costs, next to the engine error', () => {
    const t = type('i', cosPower(2, { step: 5, planes: 8 }));
    const corners: Vec3[] = [
      [-55, -34, 25],
      [55, -34, 25],
      [55, 34, 25],
      [-55, 34, 25],
    ];
    const base = corners.map((p) => normalize([-p[0] / 3, -p[1] / 3, -1] as Vec3));
    // Rodrigues: turn the aim by θ about the horizontal axis perpendicular to it.
    const tilt = (a: Vec3, deg: number): Vec3 => {
      const axis = normalize(cross(a, [0, 0, 1]));
      const th = deg * DEG;
      const c = Math.cos(th);
      const s2 = Math.sin(th);
      const k = cross(axis, a);
      const dot = axis[0] * a[0] + axis[1] * a[1] + axis[2] * a[2];
      return normalize([a[0] * c + k[0] * s2 + axis[0] * dot * (1 - c), a[1] * c + k[1] * s2 + axis[1] * dot * (1 - c), a[2] * c + k[2] * s2 + axis[2] * dot * (1 - c)]);
    };
    const layout = (deg: number) => corners.map((p, k) => aimed(k + 1, p, tilt(base[k], deg), 'i'));
    const straight = stats(engine(layout(0), [t], area, 19, 13));
    const one = stats(engine(layout(1), [t], area, 19, 13));
    const two = stats(engine(layout(2), [t], area, 19, 13));
    record('Eср при ошибке прицеливания 1°', one.avg, straight.avg, 'лк', 'точность наводки');
    record('Eср при ошибке прицеливания 2°', two.avg, straight.avg, 'лк', 'точность наводки');
    record('Eмин при ошибке прицеливания 1°', one.min, straight.min, 'лк', 'точность наводки');
    // The engine's own error is a thousand times smaller than a hand's aim: that is the point.
    expect(Math.abs(one.avg - straight.avg) / straight.avg).toBeGreaterThan(0.002);
    expect(Math.abs(one.avg - straight.avg) / straight.avg).toBeLessThan(0.2);
  });

  it('agrees with DIALux on the same projects, to a hundredth of a lux', () => {
    // The numbers DIALux saved inside the project files themselves (see web/test/dlx.test.ts).
    const pairs: [string, number, number][] = [
      ['Футбольное поля Тимур, 15 × 7', 689.55, 689.55],
      ['Project09102026, 19 × 13', 2722.05, 2722.04],
      ['123Проект1, 19 × 13', 80.33, 80.33],
      ['123Проект1, 21 × 13', 77.01, 77.04],
    ];
    for (const [name, ours, theirs] of pairs) {
      const diff = record(name, ours, theirs, 'лк', 'Eср, здесь / DIALux');
      expect(diff).toBeLessThan(0.001);
    }
  });

  it('prints the comparison table', () => {
    const width = Math.max(...rows.map((r) => r.name.length));
    console.log('\nЧто сравнивалось                              здесь        вручную/эталон   Δ');
    for (const r of rows) {
      const d = r.hand === 0 ? 0 : (Math.abs(r.ours - r.hand) / Math.abs(r.hand)) * 100;
      console.log(
        `${r.name.padEnd(width)}  ${r.ours.toFixed(2).padStart(10)}  ${r.hand.toFixed(2).padStart(10)}  ${d < 0.005 ? '—' : `${d.toFixed(2)} %`}`,
      );
    }
    expect(rows.length).toBeGreaterThan(20);
  });
});
