import { describe, expect, it } from 'vitest';
import { aimPoint } from '../src/calc/orientation';
import { TYPICAL } from '../src/design/library';
import type { Project } from '../src/model';
import { addLum, addMast, masts, mastsOnPlane, moveMast, newProject, planeOfMast, removeMast, setMastPlane } from '../src/project/edit';
import { duplicatePlane, movePlane, removePlane, updatePlane } from '../src/project/planes';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];
const plane = (project: Project) => project.grids[0];

/** The 40 × 20 site of the editor: two masts bound to the plane, one free. */
function built(): { project: Project; bound: number; free: number } {
  let project = newProject(40, 20, [type]);
  project = addMast(project, -18, 0, 12, type, 4, 'g0').project;
  project = addMast(project, 18, 0, 12, type, 4, 'g0').project;
  project = addMast(project, 0, -14, 12, type, 2).project;
  const poles = masts(project);
  return { project, bound: poles[0].id, free: poles[2].id };
}

describe('masts bound to a plane', () => {
  it('binds a mast to the plane it is placed on, and every lamp inherits it', () => {
    const project = addMast(newProject(40, 20, [type]), 0, 0, 12, type, 3, 'g0').project;
    const [mast] = masts(project);
    expect(planeOfMast(project, mast.id)).toBe('g0');
    expect(mast.lums).toHaveLength(3);
    expect(mast.lums.every((l) => l.plane === 'g0')).toBe(true);
    expect(mastsOnPlane(project, 'g0')).toHaveLength(1);
  });

  it('moves with its plane and keeps its place on it, while a free mast stays', () => {
    const { project, bound, free } = built();
    const before = new Map(masts(project).map((m) => [m.id, [m.x, m.y]] as const));
    const moved = movePlane(project, 'g0', plane(project).center[0] + 5, plane(project).center[1] - 3);
    const at = (id: number) => masts(moved).find((m) => m.id === id)!;
    expect(at(bound).x).toBeCloseTo(before.get(bound)![0] + 5, 6);
    expect(at(bound).y).toBeCloseTo(before.get(bound)![1] - 3, 6);
    expect(at(free).x).toBeCloseTo(before.get(free)![0], 6);
    expect(at(free).y).toBeCloseTo(before.get(free)![1], 6);
  });

  it('turns with its plane: the aim point goes round the same corner', () => {
    const { project, bound } = built();
    const lum = project.lums.find((l) => l.poleId === bound)!;
    const c = plane(project).center;
    const aim = aimPoint(lum.pos, lum.rot, c[2])!;
    const before = [aim[0] - c[0], aim[1] - c[1]];
    const turned = updatePlane(project, 'g0', { angle: Math.PI / 2 });
    const after = turned.lums.find((l) => l.poleId === bound)!;
    const aim2 = aimPoint(after.pos, after.rot, turned.grids[0].center[2])!;
    const c2 = turned.grids[0].center;
    // A quarter turn to the left: (u, v) becomes (−v, u) about the centre of the plane.
    expect(aim2[0] - c2[0]).toBeCloseTo(-before[1], 6);
    expect(aim2[1] - c2[1]).toBeCloseTo(before[0], 6);
    // The mast climbs nowhere: a turn is a turn on the plan.
    expect(after.pos[2]).toBeCloseTo(lum.pos[2], 6);
  });

  it('keeps the height of the masts when only the height of the plane changes', () => {
    const { project, bound } = built();
    const before = masts(project).find((m) => m.id === bound)!;
    const raised = updatePlane(project, 'g0', { z: 6 });
    const after = masts(raised).find((m) => m.id === bound)!;
    expect(after.z).toBeCloseTo(before.z, 6);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(raised.grids[0].center[2]).toBe(6);
  });

  it('goes away with its plane, and the free masts stay', () => {
    const { project, bound, free } = built();
    const two: Project = {
      ...project,
      grids: [...project.grids, { ...plane(project), id: 'g1', name: 'Вторая', center: [40, 0, 0] }],
    };
    const gone = removePlane(two, 'g0');
    expect(gone.grids.map((g) => g.id)).toEqual(['g1']);
    expect(gone.lums.some((l) => l.poleId === bound)).toBe(false);
    expect(gone.lums.some((l) => l.poleId === free)).toBe(true);
    // The last plane is never removed: there must be something to judge.
    const one = { ...two, grids: [plane(two)] };
    expect(removePlane(one, 'g0')).toEqual(one);
  });

  it('is copied with its plane, shifted by a metre, each copy on its own plane', () => {
    const { project, bound } = built();
    const { project: copied, grid } = duplicatePlane(project, 'g0');
    expect(grid).toBeDefined();
    const original = mastsOnPlane(copied, 'g0');
    const copy = mastsOnPlane(copied, grid!.id);
    expect(original).toHaveLength(2);
    expect(copy).toHaveLength(2);
    expect(copy.some((m) => m.id === bound)).toBe(false);
    expect(copy.every((m) => m.lums.every((l) => l.plane === grid!.id))).toBe(true);
    // The original keeps its own masts where they stood; the copy stands a metre away.
    expect(original.find((m) => m.id === bound)!.x).toBeCloseTo(masts(project).find((m) => m.id === bound)!.x, 6);
    expect(copy[0].x).toBeCloseTo(original[0].x + 1, 6);
    expect(copy[0].y).toBeCloseTo(original[0].y + 1, 6);
    // Lamps are not shared between the two: new ids, new poles.
    expect(copied.lums.filter((l) => l.plane === grid!.id).map((l) => l.id)).not.toContain(bound);
  });

  it('unbinds by the panel, and then stays put when the plane moves', () => {
    const { project, bound } = built();
    const free = setMastPlane(project, bound, undefined);
    expect(planeOfMast(free, bound)).toBeUndefined();
    const moved = movePlane(free, 'g0', 3, 4);
    expect(masts(moved).find((m) => m.id === bound)!.x).toBeCloseTo(masts(free).find((m) => m.id === bound)!.x, 6);
  });

  it('does not lose a lamp added to a bound mast: it joins the same plane', () => {
    const { project, bound } = built();
    const grown = addLum(project, bound);
    const lamps = grown.lums.filter((l) => l.poleId === bound);
    expect(lamps).toHaveLength(5);
    expect(lamps.every((l) => l.plane === 'g0')).toBe(true);
  });

  it('keeps a mast free when it is moved by hand across the site', () => {
    const { project, free } = built();
    const moved = moveMast(project, free, { x: 2, y: 3 });
    expect(planeOfMast(moved, free)).toBeUndefined();
    expect(masts(moved).find((m) => m.id === free)!.x).toBeCloseTo(2, 6);
  });

  it('drops the binding when the mast itself is removed', () => {
    const { project, bound } = built();
    const gone = removeMast(project, bound);
    expect(gone.lums.some((l) => l.poleId === bound)).toBe(false);
    expect(mastsOnPlane(gone, 'g0')).toHaveLength(1);
  });

  it('leaves a plane without masts alone when it is stretched from its centre', () => {
    const { project, bound } = built();
    const width = plane(project).width;
    const wider = updatePlane(project, 'g0', { width: width + 6 });
    const after = masts(wider).find((m) => m.id === bound)!;
    // A resize keeps the centre, so a mast in the middle of the plane keeps its place; the plane
    // itself is wider by six metres.
    expect(after.x).toBeCloseTo(masts(project).find((m) => m.id === bound)!.x, 6);
    expect(wider.grids[0].width).toBeCloseTo(width + 6, 6);
  });
});
