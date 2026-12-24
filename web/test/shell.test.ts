import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { acisBodies, readEnclosure } from '../src/dlx/acis';
import { enclosure, roomLight } from '../src/calc/indoor';
import { lightFigures } from '../src/calc/figures';
import { parseDlx } from '../src/dlx/parseDlx';

const load = (name: string) => parseDlx(new Uint8Array(readFileSync(new URL(`../../${name}`, import.meta.url))), name);

describe('Air dome 110x70x20m.dlx', () => {
  const project = load('Air dome 110x70x20m.dlx');
  const shell = project.shell!;

  it('reads the floodlights and the grid saved by DIALux', () => {
    expect(project.lums).toHaveLength(70);
    expect(project.types).toHaveLength(1);
    expect(project.types[0].flux).toBeCloseTo(40374.8, 0);
    expect(project.maintenance).toBe(0.9);
    expect(project.grids).toHaveLength(2);
    expect(project.grids[0].saved).toBeDefined();
  });

  it('finds the tent in the 3D model of the project', () => {
    expect(shell).toBeDefined();
    expect(shell.length).toBeCloseTo(110, 0);
    expect(shell.width).toBeCloseTo(70, 0);
    expect(shell.height).toBeCloseTo(20, 0);
    expect(shell.center[0]).toBeCloseTo(55, 0);
    expect(shell.center[1]).toBeCloseTo(35, 0);
    // The dome is widest at the ground and narrows towards the top.
    const first = shell.profile[0];
    const last = shell.profile[shell.profile.length - 1];
    expect(first.a).toBeGreaterThan(0.95);
    expect(last.a).toBeLessThan(0.85);
    expect(last.b).toBeLessThan(last.a);
    for (let k = 1; k < shell.profile.length; k++) expect(shell.profile[k].a).toBeLessThanOrEqual(shell.profile[k - 1].a + 1e-9);
  });

  it('counts the light reflected from the shell, as DIALux does', () => {
    const room = enclosure(project)!;
    expect(room.length).toBeCloseTo(shell.length, 6);
    const light = roomLight(project, room)!;
    expect(light.indirect).toBeGreaterThan(30);
    expect(light.utilization).toBeGreaterThan(0.7);
    const ours = lightFigures(project, undefined)!.eh.avg;
    const theirs = project.grids[0].saved!.reduce((s, v) => s + v, 0) / project.grids[0].saved!.length;
    expect(ours).toBeGreaterThan(theirs * 0.95);
    expect(ours).toBeLessThan(theirs * 1.05);
  });

  it('keeps an open pitch outside: no enclosure without a closed body', () => {
    // A body that lies flat on the ground (a pitch) is not an enclosure.
    expect(readEnclosure('', { lums: [[0, 0, 15]] })).toBeUndefined();
    expect(acisBodies('')).toHaveLength(0);
    expect(load('123Проект1.dlx').shell).toBeUndefined();
    expect(load('Футбольное поля Тимур.dlx').shell).toBeUndefined();
  });
});
