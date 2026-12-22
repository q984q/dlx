import { describe, expect, it } from 'vitest';
import { checkStandard, passes } from '../src/calc/check';
import { energyOf, kwhText, projectArea, usualHours } from '../src/calc/energy';
import { DEFAULT_ROOM, roomLight } from '../src/calc/indoor';
import { stats } from '../src/calc/illuminance';
import { lightFigures } from '../src/calc/figures';
import { ROOM_STANDARDS, standardById } from '../src/calc/standards';
import { backgroundLuminance, positionIndex, ugrAt, ugrSurvey } from '../src/calc/ugr';
import { TYPICAL } from '../src/design/library';
import type { Project, Room } from '../src/model';
import { placeLuminaires, roomProject, usualPlacement } from '../src/project/room';

const room: Room = { ...DEFAULT_ROOM, length: 12, width: 8, height: 3.2 };
const type = TYPICAL.find((t) => t.name.includes('200')) ?? TYPICAL[0];
const lit = (r: Room = room) => placeLuminaires(roomProject(r, [type]), r, usualPlacement(r, type));

describe('UGR', () => {
  it('follows the Guth position index of Levin for a source straight above', () => {
    // Straight along the line of sight: p = 1, that is the worst position.
    expect(positionIndex(0, 0)).toBeCloseTo(1, 6);
    // 90° above the line of sight: exp((35,2−1,22)·10⁻³·90 + 21·10⁻⁵·90²).
    expect(positionIndex(0, 90)).toBeCloseTo(Math.exp((35.2 - 1.22) * 1e-3 * 90 + 21e-5 * 8100), 6);
    // The further from the line of sight, the larger p, the weaker the glare.
    expect(positionIndex(0, 45)).toBeGreaterThan(positionIndex(0, 20));
    expect(positionIndex(20, 20)).toBeGreaterThan(positionIndex(8, 8));
    // Left and right of the line of sight glare the same.
    expect(positionIndex(-25, 30)).toBeCloseTo(positionIndex(25, 30), 9);
  });

  it('takes the background from the walls and the ceiling, E·ρ/π', () => {
    const light = { ...roomLight(lit(), room)! };
    light.walls = 100;
    light.ceiling = 200;
    light.indirect = 50;
    const walls = (150 * room.walls) / Math.PI;
    const ceiling = (250 * room.ceiling) / Math.PI;
    expect(backgroundLuminance(room, light)).toBeCloseTo((walls + ceiling) / 2, 6);
    // A yard with no lid has walls as its only background.
    expect(backgroundLuminance({ ...room, open: true }, light)).toBeCloseTo(walls, 6);
  });

  it('is a number a room can be judged by, and grows as the source gets smaller', () => {
    const project = lit();
    const light = roomLight(project, room)!;
    const eye = [0, -room.width / 2 + 0.6, 1.2] as [number, number, number];
    const one = ugrAt(project, room, light, eye, 90)!;
    expect(one.ugr).toBeGreaterThan(5);
    expect(one.ugr).toBeLessThan(40);
    expect(one.sources).toBeGreaterThan(0);

    // The same flux from a smaller luminous area: brighter and smaller — the glare grows.
    const small: Project = {
      ...project,
      types: project.types.map((t) => ({ ...t, lumArea: [t.lumArea[0] / 2, t.lumArea[1] / 2] as [number, number] })),
    };
    expect(ugrAt(small, room, roomLight(small, room)!, eye, 90)!.ugr).toBeGreaterThan(one.ugr);

    // Facing the wall, with the luminaires almost overhead, is far calmer than facing into the room.
    const away = ugrAt(project, room, light, eye, 270);
    expect(away === null || away.ugr < one.ugr).toBe(true);
  });

  it('is surveyed from the walls and the middle of the room', () => {
    const project = lit();
    const survey = ugrSurvey(project, room)!;
    expect(survey.max).toBeGreaterThan(5);
    // Eye level and the place of the worst position stay inside the room.
    expect(Math.abs(survey.at[0])).toBeLessThanOrEqual(room.length / 2);
    expect(Math.abs(survey.at[1])).toBeLessThanOrEqual(room.width / 2);
    expect(survey.background).toBeGreaterThan(0);
    // An empty room has nothing to glare.
    expect(ugrSurvey({ ...project, lums: [] }, room)).toBeNull();
  });

  it('reaches the norm check and the figures of a room', () => {
    const project = lit();
    const figures = lightFigures(project, standardById('in-office'));
    expect(figures!.ugr).toBeGreaterThan(5);

    const office = standardById('in-office')!;
    const withUgr = checkStandard(office, { eh: stats([300, 320, 280]), ugr: 26 });
    const row = withUgr.find((c) => c.id === 'ugr')!;
    expect(row.need).toBe('≤ 19');
    expect(row.value).toBe('26');
    expect(row.ok).toBe(false);
    expect(passes(withUgr)).toBe(false);

    // A room norm is not judged by the outdoor glare rating: there is no GR row at all.
    expect(withUgr.some((c) => c.id === 'gr')).toBe(false);
    const lower = checkStandard(office, { eh: stats([300, 320, 280]), ugr: 18 });
    expect(lower.find((c) => c.id === 'ugr')!.ok).toBe(true);
    // Without a UGR figure the row waits instead of pretending to pass.
    expect(checkStandard(office, { eh: stats([300]) }).find((c) => c.id === 'ugr')!.ok).toBeNull();
  });

  it('every room norm has a UGR limit from EN 12464-1', () => {
    expect(new Set(ROOM_STANDARDS.map((s) => s.ugr)).size).toBeGreaterThan(2);
    for (const s of ROOM_STANDARDS) expect(typeof s.ugr).toBe('number');
    expect(standardById('in-draw')!.ugr).toBe(16);
    expect(standardById('in-office')!.ugr).toBe(19);
    expect(standardById('in-hall')!.ugr).toBe(25);
  });
});

describe('energy', () => {
  it('counts the installed power per square metre and per 100 lx', () => {
    const project = lit();
    const area = projectArea(project);
    const power = project.lums.reduce((s, l) => s + l.power, 0);
    const e = energyOf(project, 300, 2_000);
    expect(area).toBeCloseTo(12 * 8, 6);
    expect(e.power).toBeCloseTo(power, 6);
    expect(e.area).toBeCloseTo(96, 6);
    expect(e.density).toBeCloseTo(power / 96, 6);
    // W/m² per 100 lx: the density scaled to 100 lx.
    expect(e.perLux).toBeCloseTo((power / 96 / 300) * 100, 6);
    expect(e.kwh).toBeCloseTo((power / 1000) * 2_000, 6);
    expect(e.leni).toBeCloseTo(((power / 1000) * 2_000) / 96, 6);
  });

  it('uses the room for the area and its own hours for the year', () => {
    const project = lit();
    expect(usualHours(project)).toBe(2_500);
    const e = energyOf(project, null, undefined);
    expect(e.hours).toBe(2_500);
    expect(e.perLux).toBeNull(); // no illuminance — no watts per 100 lx
    // Hours typed by the user win over the usual ones.
    expect(energyOf({ ...project, hoursPerYear: 600 }, 300).hours).toBe(600);
    expect(energyOf({ ...project, hoursPerYear: 600 }, 300).kwh).toBeCloseTo((e.power / 1000) * 600, 6);
  });

  it('turns kilowatt-hours into a yearly bill at the given tariff', () => {
    const project = lit();
    const e = energyOf(project, 300, 1_000, 30);
    expect(e.tariff).toBe(30);
    expect(e.cost).toBeCloseTo(e.kwh * 30, 6);
    // The tariff lives in the project, and the default is the KZ business price.
    expect(energyOf({ ...project, tariff: 42 }, 300, 1_000).cost).toBeCloseTo(e.kwh * 42, 6);
    expect(energyOf(project, 300, 1_000).tariff).toBe(25);
  });

  it('leaves LENI out for a pitch and writes thousands the Russian way', () => {
    const project = lit();
    const pitch = { ...project, room: undefined };
    expect(energyOf(pitch, 200).leni).toBeNull();
    expect(kwhText(9_720)).toBe('9 720');
    expect(kwhText(1_200_000)).toBe('1 200 000');
  });
});
