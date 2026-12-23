import { describe, expect, it } from 'vitest';
import { emergencyLamps, emergencyOf, emergencySurvey, emergencyVerdict, PANIC_LUX, ROUTE_LUX, ROUTE_RATIO } from '../src/calc/emergency';
import { DEFAULT_ROOM } from '../src/calc/indoor';
import { setMastEmergency } from '../src/project/edit';
import { TYPICAL } from '../src/design/library';
import type { Project, Room } from '../src/model';
import { placeLuminaires, roomProject, usualPlacement } from '../src/project/room';

const room: Room = { ...DEFAULT_ROOM, length: 12, width: 8, height: 3.2 };
const type = TYPICAL.find((t) => t.name.includes('36')) ?? TYPICAL[0];
const lit = (): Project => placeLuminaires(roomProject(room, [type]), room, usualPlacement(room, type));

describe('emergency lighting', () => {
  it('is off until a share of the flux is set', () => {
    const project = lit();
    expect(project.emergencyShare).toBeUndefined();
    expect(emergencySurvey(project)).toBeNull();
    expect(emergencyLamps(project)).toEqual([]);
  });

  it('lights the escape route and the anti-panic area with the emergency flux', () => {
    const project = lit();
    const survey = emergencySurvey(project, 0.1)!;
    expect(survey.lamps).toBe(project.lums.length);
    expect(survey.flux).toBeCloseTo(project.lums.reduce((s, l) => s + l.flux, 0) * 0.1, 6);
    // The route runs along the long axis of the room, a point every half metre.
    expect(survey.route.length).toBeCloseTo(room.length, 6);
    expect(survey.route.points).toBe(Math.round(room.length / 0.5) + 1);
    expect(survey.route.min).toBeGreaterThan(0);
    expect(survey.route.max).toBeGreaterThanOrEqual(survey.route.min);
    expect(survey.area.min).toBeGreaterThan(0);
    expect(survey.area.min).toBeLessThanOrEqual(survey.area.max);
    // The verdict is about the norms, not about the numbers.
    expect(survey.routeOk).toBe(survey.route.min >= ROUTE_LUX);
    expect(survey.areaOk).toBe(survey.area.min >= PANIC_LUX);
    expect(survey.ratioOk).toBe(survey.route.ratio <= ROUTE_RATIO);
    expect(survey.ok).toBe(survey.routeOk && survey.areaOk && survey.ratioOk);
  });

  it('scales with the share and says what is short of the norm', () => {
    const project = lit();
    const ten = emergencySurvey(project, 0.1)!;
    const twenty = emergencySurvey(project, 0.2)!;
    expect(twenty.route.min).toBeCloseTo(ten.route.min * 2, 9);
    expect(twenty.area.min).toBeCloseTo(ten.area.min * 2, 9);
    const faint = emergencySurvey(project, 0.002)!;
    expect(faint.ok).toBe(false);
    expect(emergencyVerdict(faint)).toContain('путь эвакуации');
    expect(emergencyVerdict(emergencySurvey(project, 1)!)).toBe('Аварийное освещение выполняется');
  });

  it('lets a single mast stay dark in an emergency', () => {
    const project = lit();
    const withShare: Project = { ...project, emergencyShare: 0.3 };
    const mastId = withShare.lums[0].poleId;
    const dark = setMastEmergency(withShare, mastId, 0);
    expect(dark.lums.filter((l) => emergencyOf(dark, l) === 0)).toHaveLength(
      withShare.lums.filter((l) => l.poleId === mastId).length,
    );
    const before = emergencySurvey(withShare)!;
    const after = emergencySurvey(dark)!;
    expect(after.lamps).toBeLessThan(before.lamps);
    expect(after.area.min).toBeLessThan(before.area.min);
    // Back to the project's share: undefined removes the override.
    const back = setMastEmergency(dark, mastId, undefined);
    expect(emergencySurvey(back)!.lamps).toBe(before.lamps);
  });

  it('keeps the per-lamp share inside 0…1', () => {
    const project = lit();
    const one = { ...project.lums[0], emergency: 2 };
    expect(emergencyOf({ ...project, emergencyShare: 0.1 }, one)).toBe(1);
    expect(emergencyOf({ ...project, emergencyShare: 0.1 }, { ...one, emergency: -1 })).toBe(0);
    expect(emergencyOf({ ...project, emergencyShare: 0.1 }, { ...one, emergency: undefined })).toBeCloseTo(0.1, 9);
  });
});
