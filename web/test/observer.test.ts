import { describe, expect, it } from 'vitest';
import { EYE_HEIGHT, eyeOf, gaze, glareVerdict, seenSources, viewFigures, type Viewer } from '../src/calc/observer';
import { TYPICAL } from '../src/design/library';
import { addMast, newProject } from '../src/project/edit';

/** A small pitch with a single mast of four floodlights, so the geometry is easy to reason about. */
function pitch() {
  const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
  const project = addMast(newProject(40, 20, [type]), 0, 0, 12, type, 4).project;
  return { project, type };
}

const at = (viewer: Partial<Viewer>): Viewer => ({ x: 10, y: 0, azimuth: 0, pitch: 0, ...viewer });

describe('a person standing on the pitch', () => {
  it('has the eyes at 1,6 m and looks where the angles say', () => {
    expect(eyeOf(at({ ground: 2 }))).toEqual([10, 0, 2 + EYE_HEIGHT]);
    const [x, y, z] = gaze(at({ azimuth: 90, pitch: 0 }));
    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(1, 6);
    expect(z).toBeCloseTo(0, 6);
    expect(gaze(at({ pitch: 30 }))[2]).toBeCloseTo(0.5, 6);
  });

  it('sees the lamp nearest the line of sight first, and the one behind is out of view', () => {
    const { project } = pitch();
    const toward = seenSources(project, at({ x: 10, y: 0, azimuth: 180, pitch: 40 }));
    expect(toward[0].angle).toBeLessThan(toward[toward.length - 1].angle);
    const away = seenSources(project, at({ x: 10, y: 0, azimuth: 0, pitch: 0 }));
    expect(away.every((s) => s.angle > 90 && !s.inView)).toBe(true);
    // Brightness is a real figure: a dim lamp aimed away is dark, a lamp aimed at the eye is
    // thousands of cd/m², and nothing is the 10⁶ nonsense of an edge-on projected area.
    const lit = toward.filter((s) => s.inView).map((s) => s.luminance);
    expect(Math.max(...lit)).toBeGreaterThan(1000);
    expect(Math.max(...lit)).toBeLessThan(2e7);
    const dim = toward.filter((s) => s.inView).find((s) => s.intensity < 100)!;
    expect(dim.luminance).toBeLessThan(1000);
  });

  it('rates glare by the direction of the view: looking into the lamps is worse than at the grass', () => {
    const { project } = pitch();
    const into = viewFigures(project, at({ x: 10, y: 0, azimuth: 180, pitch: 35 }));
    const down = viewFigures(project, at({ x: 10, y: 0, azimuth: 0, pitch: -30 }));
    expect(into.gr).toBeGreaterThan(down.gr);
    expect(down.gr).toBe(10);
    expect(into.veiling.length).toBeGreaterThan(0);
    expect(down.veiling).toHaveLength(0);
    // Light on the face and under the feet comes from the same photometry as the plan.
    expect(down.floorLux).toBeGreaterThan(down.faceLux);
  });

  it('walks closer to the mast and gets more light in the eye', () => {
    const { project } = pitch();
    const far = viewFigures(project, at({ x: 10, y: 0, azimuth: 180, pitch: 30 }));
    const near = viewFigures(project, at({ x: 4, y: 0, azimuth: 180, pitch: 40 }));
    const eyeLux = (f: typeof far) => f.veiling.reduce((sum, s) => sum + s.eyeLux, 0);
    expect(eyeLux(near)).toBeGreaterThan(eyeLux(far));
    // The GR is not monotone with distance — the angle to the lamp matters more than the metres.
    expect(near.gr).toBeGreaterThan(10);
  });

  it('tells the person whether the light dazzles within the norm', () => {
    expect(glareVerdict(10, 50)).toEqual({ text: 'не слепит', level: 'ok' });
    expect(glareVerdict(45, 50).level).toBe('warn');
    expect(glareVerdict(60, 50)).toEqual({ text: 'слепит', level: 'bad' });
  });
});
