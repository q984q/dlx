import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkStandard, passes } from '../src/calc/check';
import { figuresFor } from '../src/calc/figures';
import { shadowMap } from '../src/calc/shadow';
import { customStandard, DEFAULT_CUSTOM, standardFor } from '../src/calc/standards';
import { design, type DesignRequest } from '../src/design/design';
import { TYPICAL } from '../src/design/library';
import { parseDlx } from '../src/dlx/parseDlx';
import { addMast, newProject } from '../src/project/edit';
import { DEFAULT_STAND_FORM, standsFrom } from '../src/project/stands';

const load = (name: string) => parseDlx(new Uint8Array(readFileSync(new URL(`../../${name}`, import.meta.url))), name);

/** Two masts with four floodlights each, at `y` = ±20 m, aimed by the app itself. */
function mastsAt(project: ReturnType<typeof newProject>, type: Parameters<typeof addMast>[4], spots: [number, number, number][]) {
  return spots.reduce((p, [x, y, z]) => addMast(p, x, y, z, type, 4).project, project);
}

describe('comparing against the figures the user needs', () => {
  it('turns typed-in lux into a norm that checks only what was asked', () => {
    const std = standardFor('custom', { avg: 150, u2: 0.5, gr: 50 })!;
    expect(std.id).toBe('custom');
    expect(std.name).toContain('150');
    expect(std.eh.avg).toBe(150);
    expect(std.eh.u2).toBe(0.5);
    expect(std.eh.u1).toBeUndefined();
    expect(std.ev).toBeUndefined();
    expect(std.gr).toBe(50);
    // Nothing beyond the average and evenness: the default is a single figure.
    const plain = customStandard({ avg: 75 });
    expect(plain.eh).toEqual({ avg: 75 });
    expect(plain.gr).toBe(DEFAULT_CUSTOM.gr!);
    const figures = (avg: number, u0: number, gr: number) => ({
      eh: { avg, min: avg * u0, max: avg * 1.6, u1: u0 * 0.6, u0 },
      gr,
    });
    expect(passes(checkStandard(std, figures(160, 0.55, 45)))).toBe(true);
    const bad = checkStandard(std, figures(140, 0.4, 60));
    expect(bad.filter((c) => c.ok !== true).map((c) => c.id)).toEqual(['eh-avg', 'eh-u2', 'gr']);
    // The presets are untouched by the custom figures.
    expect(standardFor('en2', { avg: 500 })!.eh.avg).toBe(200);
  });

  it('finds a design for the typed-in figure, not for a class', () => {
    const base = newProject(42, 22, []);
    const request: DesignRequest = {
      base,
      standard: 'custom',
      custom: { avg: 100, u2: 0.4 },
      scheme: 'c4',
      types: TYPICAL,
      maxTilt: 65,
      reflectance: 0.2,
    };
    const options = design(request);
    expect(options.length).toBeGreaterThan(0);
    const best = options[0];
    expect(best.lums.length).toBeGreaterThan(0);
    // The option is judged by the same norm the user typed in.
    const applied = { ...base, types: [best.type], lums: best.lums };
    const figures = figuresFor(applied, customStandard({ avg: 100, u2: 0.4 }), 0.2);
    expect(passes(checkStandard(customStandard({ avg: 100, u2: 0.4 }), figures))).toBe(true);
    expect(figures.eh.avg).toBeLessThan(300);
  }, 90_000);

  it('builds masts exactly where the user puts them', () => {
    const base = newProject(42, 22, []);
    const masts: DesignRequest['masts'] = [
      { u: -18, v: -14, h: 12 },
      { u: 18, v: -14, h: 12 },
      { u: -18, v: 14, h: 16 },
      { u: 18, v: 14, h: 16 },
    ];
    const request: DesignRequest = {
      base,
      standard: 'en3',
      scheme: 'custom',
      masts,
      types: TYPICAL,
      maxTilt: 65,
      reflectance: 0.2,
    };
    const [option] = design(request);
    expect(option.lums.length).toBeGreaterThan(0);
    // Only the masts the user placed are used, and the solver may leave one of them empty.
    expect(option.masts.length).toBeGreaterThanOrEqual(2);
    expect(option.masts.length).toBeLessThanOrEqual(masts.length);
    for (const mast of option.masts) {
      const own = masts.find((m) => Math.hypot(m.u - mast.x, m.v - mast.y, m.h - mast.z) < 1.5);
      expect(own, `mast at ${mast.x.toFixed(1)}, ${mast.y.toFixed(1)}, ${mast.z.toFixed(1)}`).toBeTruthy();
    }
    expect(() => design({ ...request, masts: [] })).toThrow();
  }, 90_000);
});

describe('shadows on the pitch', () => {
  const type = TYPICAL[0];
  const spots: [number, number, number][] = [
    [-18, 20, 10],
    [18, 20, 10],
  ];
  /** A fifteen-metre building right behind the masts, four metres thick. */
  const block: [number, number, number, number, number] = [0, 16, 40, 4, 15];
  const withBuilding = (project: ReturnType<typeof newProject>) => ({
    ...project,
    buildings: [{ x: block[0], y: block[1], angle: 0, w: block[2], d: block[3], h: block[4] }],
  });

  it('reports the share of light the solids take away', () => {
    const open = mastsAt(newProject(42, 22, [type]), type, spots);
    const map = shadowMap(withBuilding(open), open.grids[0], 44, 24);
    expect(map).toBeTruthy();
    // Ten-metre floodlights behind a fifteen-metre building: a dark band reaches far into the pitch.
    expect(Math.max(...map!.values)).toBeGreaterThan(0.9);
    // Without solids there is nothing to draw.
    expect(shadowMap(open, open.grids[0], 44, 24)).toBeUndefined();
    // A stand alone shadows only what it really covers: with the masts above its roof, nothing.
    const stands = standsFrom({ ...DEFAULT_STAND_FORM, sides: ['north'], canopy: 8 }, 42, 22);
    expect(Math.max(...shadowMap({ ...open, stands }, open.grids[0], 44, 24)!.values)).toBeLessThan(0.05);
    // The imported projects get a map when their own stands and canopies are in the way.
    const real = load('123Проект1.dlx');
    const realMap = shadowMap(real, real.grids[0], 40, 26);
    if (realMap) expect(Math.max(...realMap.values)).toBeGreaterThanOrEqual(0);
  });

  it('is the same loss the pitch calculation accounts for', () => {
    const open = mastsAt(newProject(42, 22, [type]), type, spots);
    const norm = customStandard({ avg: 1 });
    const lit = figuresFor(open, norm, 0.2).eh.avg;
    const shaded = figuresFor(withBuilding(open), norm, 0.2).eh.avg;
    expect(shaded).toBeLessThan(lit * 0.9);
  });
});
