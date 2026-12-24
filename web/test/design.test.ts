import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkStandard, passes } from '../src/calc/check';
import { figuresFor } from '../src/calc/figures';
import { stats } from '../src/calc/illuminance';
import { blockerFor } from '../src/calc/occlusion';
import { planeValues } from '../src/calc/planes';
import { standardById } from '../src/calc/standards';
import { design, type DesignRequest } from '../src/design/design';
import { parseDlx } from '../src/dlx/parseDlx';
import { TYPICAL } from '../src/design/library';
import { masts, mirrorMast, newProject } from '../src/project/edit';
import { pitchFrame } from '../src/project/frame';
import { makeStands, mastsInStands, presetOf } from '../src/project/stands';

const request = (change: Partial<DesignRequest> = {}): DesignRequest => ({
  base: newProject(42, 22, []),
  standard: 'en3',
  scheme: 'auto',
  types: TYPICAL,
  maxTilt: 65,
  reflectance: 0.2,
  ...change,
});

/** Every mast has a mirror image across both axes of the pitch. */
function mirrored(spots: { x: number; y: number; z: number }[]) {
  return spots.every((a) =>
    [[-1, 1], [1, -1]].every(([i, j]) => spots.some((b) => Math.hypot(b.x - i * a.x, b.y - j * a.y, b.z - a.z) < 0.1)),
  );
}

describe('lighting recommendation', () => {
  it('finds mirrored designs that pass the standard, cheapest first', () => {
    const base = newProject(42, 22, []);
    const options = design(request({ base }));
    expect(options.length).toBeGreaterThan(1);
    expect(new Set(options.map((o) => o.scheme)).size).toBeGreaterThan(1);
    for (const option of options) {
      expect(option.ok).toBe(true);
      expect(option.lums.length).toBeGreaterThan(0);
      expect(mirrored(option.masts)).toBe(true);
      expect(option.masts.reduce((s, m) => s + m.count, 0)).toBe(option.lums.length);
      // What the option claims is what the app will calculate after applying it.
      const applied = { ...base, types: [option.type], lums: option.lums };
      const figures = figuresFor(applied, standardById('en3')!, 0.2);
      expect(figures.eh.avg).toBeCloseTo(option.figures.eh.avg, 6);
      expect(passes(checkStandard(standardById('en3')!, figures))).toBe(true);
    }
    expect(options[0].power).toBeLessThan(3);
  }, 60_000);

  it('keeps the light even between the points of the norm grid too', () => {
    const base = newProject(105, 68, []);
    const [best] = design(request({ base, standard: 'en2' }));
    expect(best.ok && best.even).toBe(true);
    // A grid four times denser than the one the norm is judged on.
    const project = { ...base, types: [best.type], lums: best.lums };
    const grid = project.grids[0];
    const dense = stats(planeValues(project, grid, 'h', 4 * grid.nx - 3, 4 * grid.ny - 3));
    expect(dense.u0).toBeGreaterThan(0.45);
    expect(dense.u1).toBeGreaterThan(0.2);
  }, 60_000);

  it('passes with the masts of a real project, whose floodlights do not mirror exactly', () => {
    const name = 'Футбольное поля Тимур.dlx';
    const base = parseDlx(new Uint8Array(readFileSync(new URL(`../../${name}`, import.meta.url))), name);
    const [best] = design(request({ base, scheme: 'current', types: base.types }));
    expect(best.ok).toBe(true);
    expect(passes(checkStandard(standardById('en3')!, figuresFor({ ...base, lums: best.lums }, standardById('en3')!, 0.2)))).toBe(true);
  }, 60_000);

  it('works around grandstands and keeps the masts out of them', () => {
    const base = { ...newProject(42, 22, []), stands: makeStands('two', 42, 22, 5, true) };
    const [best] = design(request({ base, standard: 'en2' }));
    expect(best.ok).toBe(true);
    const applied = { ...base, types: [best.type], lums: best.lums };
    expect(mastsInStands(applied)).toEqual([]);
  }, 60_000);

  it('can keep the masts that are already there', () => {
    const first = design(request())[0];
    const base = { ...newProject(42, 22, []), types: [first.type], lums: first.lums };
    const [again] = design(request({ base, scheme: 'current', types: [first.type] }));
    expect(again.ok).toBe(true);
    const at = (list: { x: number; y: number; z: number }[]) => list.map((m) => [m.x, m.y, m.z].map((v) => v.toFixed(1)).join()).sort();
    expect(at(again.masts)).toEqual(at(masts(base)));
  }, 60_000);

  it('says so when nothing passes, and explains what it cannot do', () => {
    // Too low for a full pitch: the best miss is shown with the failed checks.
    const full = newProject(105, 68, []);
    const options = design(request({ base: full, standard: 'en2', height: 10, scheme: 's4', types: [TYPICAL[2]] }));
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((o) => !o.ok)).toBe(true);
    expect(options[0].checks.some((c) => c.ok === false)).toBe(true);
    // Far too low to reach the pitch at all.
    expect(() => design(request({ base: full, height: 6, scheme: 's4', types: [TYPICAL[2]] }))).toThrow('высот');
    expect(() => design(request({ types: [] }))).toThrow('прожектор');
    expect(() => design(request({ scheme: 'current' }))).toThrow('мачт');
  }, 60_000);
});

describe('stands', () => {
  const base = newProject(105, 68, []);
  const stands = makeStands('one', 105, 68, 8, true);

  it('shade what is behind them and nothing else', () => {
    const blocked = blockerFor(base.field, stands)!;
    // From behind the north stand: the canopy hides the space under it, the seating a low mast.
    expect(blocked(0, 55, 30, 0, 43, 2.5)).toBe(true);
    expect(blocked(0, 60, 5, 0, 38, 0.5)).toBe(true);
    expect(blocked(0, 55, 30, 0, 0, 0)).toBe(false);
    expect(blocked(0, -55, 30, 0, -43, 2.5)).toBe(false);
    expect(blockerFor(base.field, [])).toBeUndefined();
  });

  it('lower the illuminance only where they stand in the way', () => {
    const lit = design(request({ base, standard: 'en3', scheme: 's4', types: [TYPICAL[2]] }))[0];
    const project = { ...base, types: [lit.type], lums: lit.lums };
    const open = stats(planeValues(project, project.grids[0]));
    const shaded = stats(planeValues({ ...project, stands }, project.grids[0]));
    expect(shaded.avg).toBeLessThanOrEqual(open.avg);
    expect(stats(planeValues(project, project.grids[0])).avg).toBeCloseTo(open.avg, 6);
  }, 60_000);

  it('are recognised as a preset and warn about masts on their ground', () => {
    expect(presetOf(stands)).toBe('one');
    expect(presetOf(undefined)).toBe('none');
    const { eu, ev } = pitchFrame(base.field!);
    expect([eu, ev]).toEqual([[1, 0], [0, 1]]);
    const lum = { id: 0, poleId: 0, typeId: TYPICAL[0].id, pos: [0, 42, 6] as [number, number, number], rot: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as never, flux: 1, power: 1, factor: 1 };
    expect(mastsInStands({ ...base, stands, lums: [lum] })).toEqual([1]);
  });
});

describe('mirroring a mast', () => {
  it('copies it to the other side with mirrored aims', () => {
    const lit = design(request())[0];
    const base = { ...newProject(42, 22, []), types: [lit.type], lums: lit.lums.filter((l) => l.poleId === 0) };
    const { project, poleId } = mirrorMast(base, 0, 'touchline');
    const [a, b] = masts(project).filter((m) => m.id === 0 || m.id === poleId);
    expect([b.x, b.y, b.z]).toEqual([a.x, -a.y, a.z].map((v) => expect.closeTo(v, 6)));
    // Both halves of the pitch get the same light.
    const values = planeValues(project, project.grids[0]);
    const { nx, ny } = project.grids[0];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) expect(values[j * nx + i]).toBeCloseTo(values[(ny - 1 - j) * nx + i], 0);
  }, 60_000);
});
