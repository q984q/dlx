import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEvaluator, gridPoints, stats } from '../src/calc/illuminance';
import { aimAt, aimPoint } from '../src/calc/orientation';
import { parseDlx } from '../src/dlx/parseDlx';

const load = (name: string) => parseDlx(new Uint8Array(readFileSync(new URL(`../../${name}`, import.meta.url))), name);

const FILES = [
  { file: 'Футбольное поля Тимур.dlx', lums: 24, masts: 4, saved: 1 },
  { file: 'Project09102026.dlx', lums: 160, masts: 4, saved: 2 },
  { file: 'Project09102026 v 2.dlx', lums: 144, masts: 4, saved: 0 },
  { file: 'Тараз футбольное поля.dlx', lums: 120, masts: 4, saved: 0 },
  { file: '123Проект1.dlx', lums: 32, masts: 6, saved: 2 },
];

describe.each(FILES)('$file', ({ file, lums, masts, saved }) => {
  const project = load(file);

  it('reads luminaires, masts and grids', () => {
    // Тимур's project overrides the flux stated in its luminaire file.
    expect(project.warnings).toHaveLength(file.includes('Тимур') ? 1 : 0);
    expect(project.lums).toHaveLength(lums);
    expect(new Set(project.lums.map((l) => l.poleId)).size).toBe(masts);
    expect(project.grids.length).toBeGreaterThan(0);
    expect(project.field).toBeDefined();
    expect(project.maintenance).toBe(0.8);
  });

  it('reproduces the illuminance DIALux saved', () => {
    const withResults = project.grids.filter((g) => g.saved);
    expect(withResults).toHaveLength(saved);
    for (const grid of withResults) {
      const values = createEvaluator(gridPoints(grid, grid.nx, grid.ny))(project.lums, project.types, project.maintenance);
      const ours = stats(values);
      const theirs = stats(grid.saved!);
      expect(Math.abs(ours.avg - theirs.avg) / theirs.avg).toBeLessThan(0.001);
      expect(Math.max(...grid.saved!.map((v, k) => Math.abs(v - values[k])))).toBeLessThan(1.5);
    }
  });

  it('keeps the orientation when re-aimed at its own aim point', () => {
    for (const lum of project.lums) {
      const target = aimPoint(lum.pos, lum.rot)!;
      const rot = aimAt(lum.pos, lum.rot, target);
      rot.flat().forEach((v, k) => expect(v).toBeCloseTo(lum.rot.flat()[k], 6));
    }
  });
});
