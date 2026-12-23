import { describe, expect, it } from 'vitest';
import { checkStandard, passes } from '../src/calc/check';
import { lightFigures } from '../src/calc/figures';
import { DEFAULT_ROOM, roomIndex, roomLight, roomSurfaces, shiftStats, withIndirect } from '../src/calc/indoor';
import { stats } from '../src/calc/illuminance';
import { planeValues } from '../src/calc/planes';
import { SPORTS, sportById } from '../src/calc/sports';
import { standardById } from '../src/calc/standards';
import { TYPICAL } from '../src/design/library';
import type { Room } from '../src/model';
import { newProject } from '../src/project/edit';
import { placeLuminaires, roomArea, roomGrid, roomProject, usualPlacement } from '../src/project/room';

const room: Room = { ...DEFAULT_ROOM, length: 12, width: 8, height: 3.2 };
const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];

const lit = (r: Room = room) => {
  const base = roomProject(r, [type]);
  return placeLuminaires(base, r, usualPlacement(r, type));
};

describe('rooms', () => {
  it('are a box with a working plane, not a pitch', () => {
    const project = roomProject(room, []);
    expect(project.room).toEqual(room);
    expect(project.field!.width).toBe(12);
    expect(project.field!.height).toBe(8);
    expect(project.grids[0].center[2]).toBe(room.plane);
    expect(project.grids[0].name).toContain('Рабочая плоскость');
    expect(project.stands ?? []).toEqual([]);
    // Six faces with inward normals: floor, ceiling and four walls.
    const surfaces = roomSurfaces(room);
    expect(surfaces).toHaveLength(6);
    expect(surfaces[0].normal).toEqual([0, 0, 1]);
    expect(surfaces[1].normal).toEqual([0, 0, -1]);
    // i = A·B / (H·(A+B)) above the working plane.
    expect(roomIndex(room)).toBeCloseTo((12 * 8) / ((3.2 - 0.8) * 20), 6);
  });

  it('spreads the luminaires evenly and points them down', () => {
    const project = lit();
    const place = usualPlacement(room, type);
    expect(project.lums).toHaveLength(place.cols * place.rows);
    for (const lum of project.lums) {
      expect(lum.pos[2]).toBeCloseTo(place.height, 6);
      expect(lum.rot[2][2]).toBeCloseTo(1, 6); // the axis up, the beam straight down
      expect(Math.abs(lum.pos[0])).toBeLessThan(room.length / 2);
      expect(Math.abs(lum.pos[1])).toBeLessThan(room.width / 2);
    }
    // Each luminaire keeps its own id and pole, so the list in the panel is one row per lamp.
    expect(new Set(project.lums.map((l) => l.id)).size).toBe(project.lums.length);
    expect(new Set(project.lums.map((l) => l.poleId)).size).toBe(project.lums.length);
  });

  it('adds the light the walls send back, and nothing when they are black', () => {
    const project = lit();
    const light = roomLight(project, room)!;
    expect(light.floor).toBeGreaterThan(0);
    expect(light.walls).toBeGreaterThan(0);
    // Downlights send nothing straight up.
    expect(light.ceiling).toBeLessThan(0.5);
    expect(light.utilization).toBeGreaterThan(0.2);
    expect(light.utilization).toBeLessThan(1);
    expect(light.indirect).toBeGreaterThan(5);
    // The flux is accounted for: what lands on the floor and the walls is the installed flux.
    const wallArea = 2 * (room.length + room.width) * room.height;
    const hit = light.floor * room.length * room.width + light.walls * wallArea + light.ceiling * room.length * room.width;
    expect(hit / light.flux).toBeGreaterThan(0.9);
    expect(hit / light.flux).toBeLessThan(1.05);

    const dark = roomLight(project, { ...room, ceiling: 0, walls: 0, floor: 0 })!;
    expect(dark.indirect).toBeLessThan(0.01);

    // More reflectance — more light, monotonically.
    const brighter = roomLight(project, { ...room, ceiling: 0.9, walls: 0.8, floor: 0.4 })!;
    expect(brighter.indirect).toBeGreaterThan(light.indirect);
  });

  it('judges the room by the working plane, reflected light included', () => {
    const project = lit();
    const grid = project.grids[0];
    const direct = stats(planeValues(project, grid));
    const light = roomLight(project, room)!;
    const total = shiftStats(direct, light.indirect);
    expect(total.avg).toBeCloseTo(direct.avg + light.indirect, 6);
    expect(total.u0).toBeGreaterThan(direct.u0); // reflected light evens the floor out
    const figures = lightFigures(project, standardById('in-office')!)!;
    expect(figures.eh.avg).toBeCloseTo(total.avg, 6);
    expect(withIndirect(planeValues(project, grid), light.indirect)[0]).toBeCloseTo(planeValues(project, grid)[0] + light.indirect, 6);
    // The office norm is checked without a glare figure: rooms have none.
    const checks = checkStandard(standardById('in-office')!, { ...figures, gr: undefined });
    expect(checks.map((c) => c.id)).not.toContain('gr');
    expect(passes(checks) || checks.some((c) => c.id === 'eh-avg')).toBe(true);
  });

  it('takes the usual luminaire spacing from the mounting height', () => {
    const tall = usualPlacement({ ...room, height: 6 }, type);
    const low = usualPlacement(room, type);
    expect(tall.cols).toBeLessThan(low.cols);
    expect(tall.rows).toBeLessThanOrEqual(low.rows);
    expect(tall.height).toBeCloseTo(5.9, 6);
  });
});

describe('sports objects', () => {
  it('knows the lit size of every sport and the levels for it', () => {
    expect(SPORTS.length).toBeGreaterThanOrEqual(10);
    for (const sport of SPORTS) {
      expect(sport.length).toBeGreaterThan(sport.width);
      expect(sport.lx[0]).toBeLessThan(sport.lx[1]);
      expect(sport.lx[1]).toBeLessThan(sport.lx[2]);
    }
    const tennis = sportById('tennis')!;
    // ITF: 23,77 × 10,97 м — the court is written with its centimetres, not rounded to 23,8 × 11.
    expect(tennis.length).toBeCloseTo(23.77, 2);
    expect(tennis.width).toBeCloseTo(10.97, 2);
    // A pitch is built from the sport, not from a fixed 105 × 68.
    const pitch = newProject(tennis.length, tennis.width, []);
    expect(pitch.field!.width).toBeCloseTo(23.77, 6);
    expect(pitch.field!.height).toBeCloseTo(10.97, 6);
    expect(roomArea(room).name).toBe('Помещение');
    expect(roomGrid(room).nx).toBeGreaterThan(4);
  });
});
