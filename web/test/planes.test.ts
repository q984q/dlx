import { describe, expect, it } from 'vitest';
import { planeValues } from '../src/calc/planes';
import { stats } from '../src/calc/illuminance';
import { TYPICAL } from '../src/design/library';
import type { Project } from '../src/model';
import { addMast, newProject } from '../src/project/edit';
import {
  addPlane,
  addPlaneFromCorners,
  duplicatePlane,
  gridFromCorners,
  MAX_PLANE,
  planeAngle,
  planeAxes,
  planeGrid,
  planeName,
  planeOf,
  movePlane,
  removePlane,
  sampleSize,
  updatePlane,
} from '../src/project/planes';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];

/** A 40 × 20 pitch with two masts of four floodlights: something for a plane to measure. */
function lit(): Project {
  let project = newProject(40, 20, [type]);
  project = addMast(project, -22, -12, 12, type, 4).project;
  return addMast(project, 22, 12, 12, type, 4).project;
}

describe('calculation planes', () => {
  it('turns two dragged corners into a rectangle of the right size and place', () => {
    const project = lit();
    const grid = gridFromCorners(project, { x0: 8, y0: 6, x1: -2, y1: -4 }, 'p1', 'Плоскость 1');
    expect(grid.width).toBeCloseTo(10, 5);
    expect(grid.height).toBeCloseTo(10, 5);
    expect(grid.center[0]).toBeCloseTo(3, 5);
    expect(grid.center[1]).toBeCloseTo(1, 5);
    expect(grid.center[2]).toBe(project.field!.center[2]);
    // Odd number of points on both sides, so the middle of the plane is a sample.
    expect(grid.nx % 2).toBe(1);
    expect(grid.ny % 2).toBe(1);
    expect(grid.nx).toBeGreaterThan(2);
  });

  it('keeps its own underlay: volleyball lines on a plane inside a hall', () => {
    const project = lit();
    const grid = project.grids[0];
    const rink = updatePlane(project, grid.id, { width: 18, height: 9, marking: 'volleyball' });
    const plane = planeOf(rink, grid.id)!;
    expect(plane.marking).toBe('volleyball');
    expect(plane.width).toBeCloseTo(18, 5);
    // «Как у объекта» clears it: the plane carries the lines of the site again.
    const back = updatePlane(rink, grid.id, { marking: '' });
    expect(planeOf(back, grid.id)!.marking).toBeUndefined();
    // Sizes and place can change without losing the underlay, and a copy keeps it.
    const moved = updatePlane(rink, grid.id, { x: 12, angle: 0.5 });
    expect(planeOf(moved, grid.id)!.marking).toBe('volleyball');
    const copy = duplicatePlane(rink, grid.id);
    expect(copy.grid?.marking).toBe('volleyball');
  });

  it('keeps the sampling in step with the size, within reason', () => {
    const small = sampleSize(4, 2);
    const big = sampleSize(105, 68);
    expect(big[0]).toBeGreaterThan(small[0]);
    expect(big[1]).toBeGreaterThan(small[1]);
    expect(big[0]).toBeLessThanOrEqual(61);
    expect(sampleSize(MAX_PLANE, MAX_PLANE)[0]).toBeLessThanOrEqual(61);
    // The same rule as the project raster: a small court is sampled finely, the least is 5 × 5.
    expect(sampleSize(0.5, 0.5)).toEqual([5, 5]);
    // Odd counts put the centre of the plane among the points.
    const hall = sampleSize(28, 15);
    expect(hall[0] % 2).toBe(1);
    expect(hall[1] % 2).toBe(1);
    expect(hall[0]).toBeGreaterThan(sampleSize(8, 6)[0]);
  });

  it('adds a plane to a project that already has one', () => {
    const project = lit();
    const { project: next, grid } = addPlane(project, { x: 10, y: 5, width: 12, height: 6 });
    expect(next.grids.length).toBe(2);
    expect(grid.name).toBe('Плоскость 1');
    expect(grid.id).not.toBe(project.grids[0].id);
    expect(next.grids[1]).toBe(grid);
    // The original project is untouched: undo has something to go back to.
    expect(project.grids.length).toBe(1);
    expect(planeOf(next, grid.id)?.id).toBe(grid.id);
    expect(planeOf(next, undefined)?.id).toBe(project.grids[0].id);
  });

  it('adds a plane from a rectangle drawn on the plan', () => {
    const project = lit();
    const { project: next, grid } = addPlaneFromCorners(project, { x0: -6, y0: -3, x1: 6, y1: 3 });
    expect(next.grids.at(-1)!.id).toBe(grid.id);
    expect(grid.width).toBe(12);
    expect(grid.height).toBe(6);
    expect(gridFromCorners(project, { x0: 6, y0: 3, x1: -6, y1: -3 }, 'p9', 'x').width).toBe(12);
  });

  it('changes size, place and turn, and drops the values that no longer fit', () => {
    const project = lit();
    const { project: added, grid } = addPlane(project, { x: 0, y: 0, width: 20, height: 10 });
    const withSaved: Project = { ...added, grids: added.grids.map((g) => (g === grid ? { ...g, saved: [1, 2, 3] } : g)) };
    const turned = updatePlane(withSaved, grid.id, { width: 14, height: 7, angle: Math.PI / 6, z: 0.8 });
    const after = turned.grids.find((g) => g.id === grid.id)!;
    expect(after.width).toBe(14);
    expect(after.height).toBe(7);
    expect(planeAngle(after)).toBeCloseTo(Math.PI / 6, 6);
    expect(after.center[2]).toBe(0.8);
    expect(after.saved).toBeUndefined();
    // Sizes beyond what a plane may be are clamped, not accepted.
    expect(updatePlane(turned, grid.id, { width: 9999 }).grids.find((g) => g.id === grid.id)!.width).toBe(MAX_PLANE);
    expect(updatePlane(turned, grid.id, { width: 0.01 }).grids.find((g) => g.id === grid.id)!.width).toBe(0.5);
  });

  it('moves a plane with its centre, keeping the size and the turn', () => {
    const project = lit();
    const { project: two, grid } = addPlane(project, { x: 2, y: 3, width: 12, height: 6, angle: Math.PI / 5 });
    const moved = movePlane(two, grid.id, -8, 5).grids.find((g) => g.id === grid.id)!;
    expect(moved.center[0]).toBe(-8);
    expect(moved.center[1]).toBe(5);
    expect(moved.width).toBe(12);
    expect(moved.height).toBe(6);
    expect(planeAngle(moved)).toBeCloseTo(Math.PI / 5, 6);
    // The same handles the size: a court from the list of sports is a patch of two numbers alone.
    const court = updatePlane(two, grid.id, { width: 18, height: 9 }).grids.find((g) => g.id === grid.id)!;
    expect(court.center).toEqual(grid.center);
    expect(planeAngle(court)).toBeCloseTo(Math.PI / 5, 6);
    expect(court.nx).toBe(sampleSize(18, 9)[0]);
  });

  it('turns the axes without changing their length', () => {
    const { ax, ay } = planeAxes(Math.PI / 3);
    for (const v of [ax, ay]) expect(Math.hypot(v[0], v[1])).toBeCloseTo(1, 9);
    expect(ax[0] * ay[0] + ax[1] * ay[1]).toBeCloseTo(0, 9);
    const grid = planeGrid(
      { id: 'p1', name: 'x', center: [0, 0, 0], ax: [1, 0, 0], ay: [0, 1, 0], width: 10, height: 10, nx: 5, ny: 5 },
      { angle: Math.PI / 2 },
    );
    expect(planeAngle(grid)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('never leaves the project without a plane', () => {
    const project = lit();
    expect(removePlane(project, project.grids[0].id)).toBe(project);
    const { project: two, grid } = addPlane(project, { x: 0, y: 0, width: 8, height: 4 });
    expect(removePlane(two, grid.id).grids.length).toBe(1);
  });

  it('copies a plane beside the original, with its own id and a name of its own', () => {
    const project = lit();
    const { project: two, grid } = addPlane(project, { x: 0, y: 0, width: 8, height: 4 });
    const copy = duplicatePlane(two, grid.id);
    expect(copy.grid).toBeTruthy();
    expect(copy.grid!.id).not.toBe(grid.id);
    expect(copy.grid!.width).toBe(8);
    expect(copy.grid!.center[0]).toBeCloseTo(1, 5);
    expect(copy.grid!.name).toBe('Плоскость 2');
    expect(planeName(copy.project)).toBe('Плоскость 3');
  });

  it('is judged by the same numbers as any other surface', () => {
    const project = lit();
    const { project: next, grid } = addPlane(project, { x: 0, y: 0, width: 12, height: 8 });
    const values = planeValues(next, grid);
    expect(values.length).toBe(grid.nx * grid.ny);
    const s = stats(values);
    expect(s.avg).toBeGreaterThan(0);
    expect(s.max).toBeGreaterThanOrEqual(s.avg);
    expect(Number.isFinite(s.min)).toBe(true);
    // A plane far outside the lit area sees far less light than one under the lamps.
    const far = updatePlane(next, grid.id, { x: 200, y: 200 });
    const farValues = planeValues(far, far.grids.find((g) => g.id === grid.id)!);
    expect(stats(farValues).avg).toBeLessThan(s.avg);
  });
});
