import { describe, expect, it } from 'vitest';
import { DEFAULT_ROOM, mountHeight, roomIndex, roomLight, roomSurfaces } from '../src/calc/indoor';
import {
  ceilingArea,
  ceilingPatches,
  meanHeight,
  ridgeAlongX,
  riseForAngle,
  roofAngle,
  roofHeightLocal,
  roofIsFlat,
  roofLabel,
  roofVolume,
} from '../src/calc/roof';
import { TYPICAL } from '../src/design/library';
import type { Room } from '../src/model';
import { placeLuminaires, roomProject, usualPlacement } from '../src/project/room';

const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];
const base: Room = { ...DEFAULT_ROOM, length: 12, width: 8, height: 3.2 };
const withRoof = (patch: Partial<Room>): Room => ({ ...base, ...patch });

describe('roofs of rooms', () => {
  it('a flat roof is the plain box it always was', () => {
    expect(roofIsFlat({ kind: 'flat', rise: 2 })).toBe(true);
    expect(meanHeight(base)).toBeCloseTo(3.2, 9);
    expect(ceilingArea(base)).toBeCloseTo(96, 9);
    expect(roofVolume(base)).toBeCloseTo(96 * 3.2, 9);
    expect(roofLabel(base)).toBe('плоская');
    // The flat ceiling stays a single surface: the old numbers do not move.
    expect(roomSurfaces(base).filter((s) => s.kind === 'ceiling')).toHaveLength(1);
  });

  it('a two-slope roof rises to the ridge and stays at the walls', () => {
    const room = withRoof({ roof: { kind: 'gable', rise: 2, ridge: 'x' } });
    // Ridge along x: the height depends on y only.
    expect(roofHeightLocal(room, 0, 0)).toBeCloseTo(5.2, 9);
    expect(roofHeightLocal(room, 6, 0)).toBeCloseTo(5.2, 9);
    expect(roofHeightLocal(room, 0, 4)).toBeCloseTo(3.2, 9);
    expect(roofHeightLocal(room, 0, -4)).toBeCloseTo(3.2, 9);
    // Symmetric: the mean is half the rise above the walls.
    expect(meanHeight(room)).toBeCloseTo(4.2, 1);
    // Two slopes of length √(4² + 2²) each.
    expect(ceilingArea(room)).toBeCloseTo(2 * 12 * Math.hypot(4, 2), 0);
    expect(roofAngle(room)).toBeCloseTo((Math.atan(2 / 4) * 180) / Math.PI, 6);
  });

  it('the ridge can run the other way, and a shed is high on one wall', () => {
    const across = withRoof({ roof: { kind: 'gable', rise: 2, ridge: 'y' } });
    expect(ridgeAlongX(across.roof!)).toBe(false);
    expect(roofHeightLocal(across, 0, 3)).toBeCloseTo(5.2, 9);
    expect(roofHeightLocal(across, 6, 0)).toBeCloseTo(3.2, 9);

    const shed = withRoof({ roof: { kind: 'shed', rise: 1.5, ridge: 'x' } });
    expect(roofHeightLocal(shed, 0, -4)).toBeCloseTo(4.7, 9);
    expect(roofHeightLocal(shed, 0, 4)).toBeCloseTo(3.2, 9);
    // Half of the rise on average, as for a symmetric roof.
    expect(meanHeight(shed)).toBeCloseTo(3.95, 1);
    // The pitch of a shed is the rise over the whole width.
    expect(roofAngle(shed)).toBeCloseTo((Math.atan(1.5 / 8) * 180) / Math.PI, 6);
  });

  it('a hip roof is lower at every corner than at the ridge, and a vault is an arch', () => {
    const hip = withRoof({ roof: { kind: 'hip', rise: 2, ridge: 'x' } });
    expect(roofHeightLocal(hip, 0, 0)).toBeCloseTo(5.2, 9);
    expect(roofHeightLocal(hip, 6, 4)).toBeCloseTo(3.2, 9);
    // Along the long axis the ridge runs a while before the hips take over.
    expect(roofHeightLocal(hip, 5, 0)).toBeLessThan(5.2);
    expect(roofHeightLocal(hip, 3, 0)).toBeGreaterThan(roofHeightLocal(hip, 5, 0));

    const vault = withRoof({ roof: { kind: 'vault', rise: 2, ridge: 'x' } });
    expect(roofHeightLocal(vault, 0, 0)).toBeCloseTo(5.2, 9);
    expect(roofHeightLocal(vault, 0, 2)).toBeCloseTo(3.2 + 2 * Math.sqrt(1 - 0.25), 6);
    expect(roofHeightLocal(vault, 0, 4)).toBeCloseTo(3.2, 9);
    // A barrel holds more air than a tent of the same rise: the mean of √(1−t²) is π/4.
    expect(meanHeight(vault)).toBeCloseTo(3.2 + (2 * Math.PI) / 4, 1);
  });

  it('the pitch and the rise are two views of the same roof', () => {
    const room = withRoof({ roof: { kind: 'gable', rise: 2, ridge: 'x' } });
    const angle = roofAngle(room);
    expect(riseForAngle(room, angle)).toBeCloseTo(2, 6);
    const steeper = withRoof({ roof: { ...room.roof!, rise: riseForAngle(room, 35) } });
    expect(roofAngle(steeper)).toBeCloseTo(35, 6);
  });

  it('the pitched ceiling is many tilted pieces, all looking down into the room', () => {
    const room = withRoof({ roof: { kind: 'gable', rise: 2, ridge: 'x' } });
    const patches = ceilingPatches(room, 6, 4);
    expect(patches).toHaveLength(24);
    for (const p of patches) expect(p.normal[2]).toBeLessThan(0);
    const area = patches.reduce((s, p) => s + p.area.width * p.area.height, 0);
    expect(area).toBeCloseTo(ceilingArea(room), 0);
    // A flat ceiling is one patch with the normal straight down.
    const flat = ceilingPatches(base, 1, 1);
    expect(flat).toHaveLength(1);
    expect(flat[0].normal[2]).toBeCloseTo(-1, 9);
  });

  it('the room index and the reflected light feel the extra height', () => {
    const flat = placeLuminaires(roomProject(base, [type]), base, usualPlacement(base, type));
    const room = withRoof({ roof: { kind: 'gable', rise: 2, ridge: 'x' } });
    const lit = placeLuminaires(roomProject(room, [type]), room, usualPlacement(room, type));
    // A taller room has a lower index: less of the light lands on the walls. Without a mounting
    // height the index follows the mean ceiling height.
    expect(roomIndex(room)).toBeLessThan(roomIndex(base));
    expect(roomIndex(room)).toBeCloseTo((96 / ((meanHeight(room) - room.plane) * 20)), 6);
    // The luminaires hang 0,1 m below the ceiling, so the index the light is computed with is taken
    // from their height above the working plane (audit, finding 5).
    expect(roomIndex(base, mountHeight(flat, base))).toBeGreaterThan(roomIndex(base));
    const a = roomLight(flat, base)!;
    const b = roomLight(lit, room)!;
    // More ceiling, more wall area: the reflected part changes, and the index is written with it.
    expect(b.roomIndex).toBeCloseTo(roomIndex(room, mountHeight(lit, room)), 6);
    expect(b.indirect).not.toBeCloseTo(a.indirect, 3);
  });

  it('luminaires hang under the slope when asked, and stay level when not', () => {
    const room = withRoof({ roof: { kind: 'gable', rise: 2, ridge: 'x' } });
    const project = roomProject(room, [type]);
    const steep = placeLuminaires(project, room, { cols: 3, rows: 3, height: 3.1, type, follow: true });
    const level = placeLuminaires(project, room, { cols: 3, rows: 3, height: 3.1, type, follow: false });
    // Rows of three: one on the ridge, two nearer the walls.
    const z = (p: typeof steep, y: number) => p.lums.find((l) => Math.abs(l.pos[1] - y) < 0.2)!.pos[2];
    expect(z(steep, 0)).toBeCloseTo(5.2 - 0.1, 6);
    expect(z(steep, 0)).toBeGreaterThan(z(steep, 2.667) + 0.5);
    // Without «по скату» all of them are at the height typed in the field.
    for (const l of level.lums) expect(l.pos[2]).toBeCloseTo(3.1, 6);
  });
});
