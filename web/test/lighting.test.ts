import { describe, expect, it } from 'vitest';
import { createEvaluator, gridPoints } from '../src/calc/illuminance';
import { TYPICAL } from '../src/design/library';
import type { Photometry, Project } from '../src/model';
import { addMast, newProject } from '../src/project/edit';
import { ATLAS_C, ATLAS_G, MAX_BOXES, MAX_LIGHTS, LightSet, buildLightData, illuminanceAt, occludersOf } from '../src/render3d/lighting';

/** A smooth table: the atlas resamples it almost exactly, so the comparison is about geometry. */
function lambert(): Photometry {
  const g = Array.from({ length: 19 }, (_, k) => k * 5);
  const c = [0, 90, 180, 270];
  return { c, g, i: c.map(() => g.map((deg) => Math.max(0, Math.cos((deg * Math.PI) / 180)) * 400)) };
}

const type = { ...TYPICAL[0], id: 'probe', photometry: lambert() };

function pitch(): Project {
  let project = newProject(105, 68, [type]);
  project = addMast(project, -60, -40, 25, type, 4).project;
  project = addMast(project, 60, 40, 25, type, 4).project;
  return project;
}

describe('lighting of the 3D scene', () => {
  it('sums the same light as the calculator, point by point', () => {
    const project = pitch();
    const data = buildLightData(project);
    expect(data.count).toBe(8);
    const area = project.field!;
    const points = gridPoints(area, 7, 5, area.center[2]);
    const values = createEvaluator(new Float64Array(points), [0, 0, 1])(project.lums, project.types, project.maintenance ?? 1);
    let worst = 0;
    let scale = 0;
    for (let k = 0; k < values.length; k++) {
      const mine = illuminanceAt(data, [], [points[3 * k], points[3 * k + 1], points[3 * k + 2]], [0, 0, 1]);
      worst = Math.max(worst, Math.abs(mine - values[k]));
      scale = Math.max(scale, values[k]);
    }
    expect(scale).toBeGreaterThan(10);
    expect(worst / scale).toBeLessThan(0.01);
  });

  it('drops the tail of a very large scheme, and says so', () => {
    let project = newProject(105, 68, [type]);
    for (let k = 0; k < 12; k++) project = addMast(project, -60 + k * 11, -40, 25, type, 10).project;
    expect(project.lums.length).toBe(MAX_LIGHTS + 24);
    const data = buildLightData(project);
    expect(data.count).toBe(MAX_LIGHTS);
    expect(data.dropped).toBe(24);
    const lights = new LightSet();
    lights.update(project, project.field!.center[2]);
    expect(lights.truncated).toBe(true);
  });

  it('keeps the brightest lamps and the atlas of every type', () => {
    const project = pitch();
    const data = buildLightData(project);
    expect(data.atlas.length).toBe(ATLAS_C * ATLAS_G * project.types.length);
    // The C0/gamma 0 cell is the peak of the table, and it travels to the GPU unchanged.
    const peak = Math.max(...data.atlas);
    expect(peak).toBeCloseTo(400, 3);
    expect(data.aim[0] * data.pos[0]).toBeLessThan(data.aim[0] * (data.pos[0] + 1));
  });

  it('turn a stand and a building into the boxes that cast the shadow', () => {
    const project: Project = {
      ...pitch(),
      stands: [{ side: 'north', distance: 2, length: 40, rows: 10, rowDepth: 0.8, rise: 0.4, front: 1, roof: 12 }],
      buildings: [
        { x: -70, y: 0, angle: 0, w: 20, d: 10, h: 8 },
        { x: 70, y: 0, angle: Math.PI / 2, w: 20, d: 10, h: 0 },
      ],
    };
    const boxes = occludersOf(project, 0);
    // The flat building casts nothing, so one stand and one building remain.
    expect(boxes.length).toBe(2);
    expect(boxes.length).toBeLessThanOrEqual(MAX_BOXES);
    for (const box of boxes) for (let k = 0; k < 3; k++) expect(box.max[k]).toBeGreaterThan(box.min[k]);
    // The stand is on the north side: its box lies beyond the touchline.
    const stand = boxes.find((b) => b.min[1] > 30)!;
    expect(stand).toBeTruthy();
    expect(stand.max[2]).toBeCloseTo(12, 5);
  });

  it('leaves no light under a solid that stands in the way', () => {
    const project = pitch();
    const data = buildLightData(project);
    const p: [number, number, number] = [-50, -30, 0];
    const open = illuminanceAt(data, [], p, [0, 0, 1]);
    // A wall right on the line from the lamp to the point takes it away.
    const lamp = [data.pos[0], data.pos[1], data.pos[2]];
    const wall = {
      min: [lamp[0] - 4, lamp[1] - 4, 0] as [number, number, number],
      max: [lamp[0] + 4, lamp[1] + 4, lamp[2] + 4] as [number, number, number],
    };
    const shut = illuminanceAt(data, [wall], p, [0, 0, 1]);
    expect(open).toBeGreaterThan(0);
    expect(shut).toBeLessThan(open * 0.9);
  });

  it('hands the shaders a table of the right size and no texture without lamps', () => {
    const lights = new LightSet();
    const project = pitch();
    lights.update(project, 0);
    expect(lights.uniforms.uLightCount.value).toBe(8);
    expect(lights.uniforms.uPhoto.value).toBeTruthy();
    expect(lights.uniforms.uPhotoSize.value.x).toBe(ATLAS_G);
    expect(lights.uniforms.uPhotoSize.value.y).toBe(ATLAS_C * project.types.length);
    // A stand of the project is handed to the shaders as a box that casts a shadow.
    lights.update({ ...project, stands: [{ side: 'north', distance: 2, length: 40, rows: 10, rowDepth: 0.8, rise: 0.4, front: 1, roof: 12 }] }, 0);
    expect(lights.uniforms.uBoxCount.value).toBe(1);
    expect(lights.uniforms.uBoxMax.value[2]).toBeCloseTo(12, 4);
    const bare = newProject(105, 68, [type]);
    lights.update(bare, 0);
    expect(lights.uniforms.uLightCount.value).toBe(0);
    expect(lights.truncated).toBe(false);
    lights.dispose();
  });
});
