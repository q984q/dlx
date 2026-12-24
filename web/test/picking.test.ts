import { describe, expect, it } from 'vitest';
import { aimPoint } from '../src/calc/orientation';
import { standRect } from '../src/calc/occlusion';
import { TYPICAL } from '../src/design/library';
import type { Area, Building, Decor, Project, Stand } from '../src/model';
import { addMast, masts, newProject } from '../src/project/edit';
import { pitchFrame } from '../src/project/frame';
import type { PlanScene } from '../src/render/drawPlan';
import { hitTest, toScreen } from '../src/render/drawPlan';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];

const field: Area = { name: 'Поле', center: [0, 0, 0], ax: [1, 0, 0], ay: [0, 1, 0], width: 40, height: 20 };
const stand: Stand = { side: 'north', distance: 1, length: 40, rows: 6, rowDepth: 0.8, rise: 0.4, front: 0.6 };
const building: Building = { x: -16, y: 8, angle: Math.PI / 4, w: 6, d: 4, h: 9 };
const model: Decor = { id: 'tree-1', key: 'tree', name: 'Дерево', x: 16, y: -6, angle: 0, scale: 1 };

/** A pitch with every kind of object on it: stands, a block, a model, masts and two planes. */
function site(): { scene: PlanScene; project: Project } {
  let project = newProject(40, 20, [type]);
  project = addMast(project, -20, -12, 12, type, 4, 'g0').project;
  project = addMast(project, 20, 12, 12, type, 4, 'g0').project;
  const planes = [
    { grid: { ...project.grids[0], id: 'p1', width: 10, height: 6 }, selected: true },
    { grid: { ...project.grids[0], id: 'p2', width: 10, height: 6, center: [1, 1, 0] as [number, number, number] }, selected: false },
  ];
  const scene: PlanScene = {
    field,
    planes,
    masts: masts(project),
    stands: [stand],
    buildings: [building],
    decor: [model],
    ground: 0,
    scaleMax: 300,
    show: { heat: true, isolines: true, values: false, aims: true },
  };
  return { scene, project };
}

const view = { cx: 0, cy: 0, scale: 10 };
const W = 800;
const H = 600;
const at = (x: number, y: number) => {
  const [px, py] = toScreen(view, W, H, x, y);
  return [px, py] as const;
};
const hit = (scene: PlanScene, x: number, y: number) => {
  const [px, py] = at(x, y);
  return hitTest(scene, view, W, H, px, py);
};

/** Centre of a stand, in world metres, from the same geometry the drawing uses. */
function standPoint(s: Stand): [number, number] {
  const frame = pitchFrame(field);
  const [u0, v0, u1, v1] = standRect(frame, s);
  return frame.world((u0 + u1) / 2, (v0 + v1) / 2);
}

describe('a click on the plan picks the object under the cursor', () => {
  it('picks a mast by its own point', () => {
    const { scene } = site();
    expect(hit(scene, -20, -12)).toEqual({ kind: 'mast', mast: scene.masts[0].id });
  });

  it('picks a stand by the area it covers', () => {
    const { scene } = site();
    const [x, y] = standPoint(stand);
    expect(hit(scene, x, y)).toEqual({ kind: 'stand', stand: 0 });
  });

  it('picks a block of a building, even when the block is turned', () => {
    const { scene } = site();
    expect(hit(scene, -16, 8)).toEqual({ kind: 'building', building: 0 });
    // Inside the turned rectangle but on the wrong side of its own axes: the corner is clipped.
    expect(hit(scene, -11.5, 8)).toBeNull();
  });

  it('picks a ready-made model by its footprint', () => {
    const { scene } = site();
    expect(hit(scene, 16, -6)).toEqual({ kind: 'decor', decor: 'tree-1' });
    // Three metres away is still the model's footprint at scale 1; eight is not.
    expect(hit(scene, 16, -2.5)).toEqual({ kind: 'decor', decor: 'tree-1' });
    expect(hit(scene, 16, 4)).toBeNull();
    // A model at a third of the scale is picked closer: 3,6 m away is inside its footprint at
    // scale 1 and outside it at 0,4.
    const small = { ...scene, decor: [{ ...model, x: 30, y: -6, scale: 0.4 }] };
    expect(hit(scene, 30, -2.4)).toBeNull();
    expect(hit({ ...scene, decor: [{ ...model, x: 30, y: -6 }] }, 30, -2.4)).toEqual({ kind: 'decor', decor: 'tree-1' });
    expect(hit(small, 30, -6)).toEqual({ kind: 'decor', decor: 'tree-1' });
    expect(hit(small, 30, -1.5)).toBeNull();
  });

  it('picks a plane by its rectangle, the topmost one first', () => {
    const { scene } = site();
    expect(hit(scene, 4, 2)).toEqual({ kind: 'plane', plane: 'p2' });
    // Outside both rectangles the same click finds nothing.
    expect(hit(scene, 4, 5)).toBeNull();
  });

  it('puts the smaller object before the bigger one', () => {
    const { scene } = site();
    // The mast at (20, 12) stands inside the north stand and on the plane: the mast is picked.
    expect(hit(scene, 20, 12)).toEqual({ kind: 'mast', mast: scene.masts[1].id });
    // An aim point beats the mast it belongs to.
    const lum = scene.masts[0].lums[0];
    const aim = aimPoint(lum.pos, lum.rot, 0)!;
    expect(hit(scene, aim[0], aim[1])).toEqual({ kind: 'aim', lum: lum.id, mast: lum.poleId });
  });

  it('hides aim points with the switch, as the picture does', () => {
    const { scene } = site();
    const lum = scene.masts[0].lums[0];
    const aim = aimPoint(lum.pos, lum.rot, 0)!;
    const quiet = { ...scene, show: { ...scene.show, aims: false } };
    expect(hit(quiet, aim[0], aim[1])).toBeNull();
    // A selected mast keeps its cross even when the others are hidden — the same rule the
    // picture follows: the chosen mast is drawn, the rest of the aims are not.
    const one = { ...quiet, selectedMast: lum.poleId, selectedLum: lum.id };
    expect(hit(one, aim[0], aim[1])).toEqual({ kind: 'aim', lum: lum.id, mast: lum.poleId });
  });

  it('finds nothing on the empty ground', () => {
    const { scene } = site();
    expect(hit(scene, -35, 25)).toBeNull();
  });

  it('keeps the pixel radii honest at any zoom', () => {
    const { scene } = site();
    // A mast has a 13-pixel reach: at 10 px/m that is 1,3 m and at 2 px/m it is 6,5 m.
    const close = { ...scene, masts: [scene.masts[0]] };
    expect(hit(close, -18.8, -12)).not.toBeNull();
    expect(hit(close, -18.4, -12)).toBeNull();
    const zoomed = { cx: 0, cy: 0, scale: 2 };
    const [px, py] = toScreen(zoomed, W, H, -15, -12);
    expect(hitTest(close, zoomed, W, H, px, py)).toEqual({ kind: 'mast', mast: scene.masts[0].id });
  });
});
