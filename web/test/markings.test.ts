import { describe, expect, it } from 'vitest';
import { TEMPLATES, buildTemplate } from '../src/design/templates';
import {
  COURT,
  MARKINGS,
  markingKind,
  markingName,
  markingOf,
  markingOfPlane,
  markingOfSport,
  markingsFor,
  pitchMarkings,
  type MarkingKind,
  type Shape,
} from '../src/render/markings';

/** Every point of a shape, arcs included, so that a wrong quarter circle cannot hide. */
function pointsOf(shape: Shape): [number, number][] {
  if (shape.kind === 'dot') return [[shape.x, shape.y]];
  if (shape.kind === 'line') return shape.points;
  return [shape.from, (shape.from + shape.to) / 2, shape.to].map(
    (a) => [shape.x + shape.r * Math.cos(a), shape.y + shape.r * Math.sin(a)] as [number, number],
  );
}

const kinds = MARKINGS.map((m) => m.id).filter((id): id is Exclude<MarkingKind, 'none'> => id !== 'none');

describe('underlays of the objects', () => {
  it('draws every court in its own metres and keeps it inside the area', () => {
    for (const kind of kinds) {
      const [length, width] = COURT[kind];
      const shapes = markingsFor(kind, length, width);
      expect(shapes.length, kind).toBeGreaterThan(2);
      // Goals and nets are drawn on the outside of the line by 2 m on a pitch, less elsewhere.
      const margin = kind === 'football' ? 2.1 : 0.9;
      for (const shape of shapes) {
        for (const [x, y] of pointsOf(shape)) {
          expect(Math.abs(x), `${kind} x=${x}`).toBeLessThanOrEqual(length / 2 + margin);
          expect(Math.abs(y), `${kind} y=${y}`).toBeLessThanOrEqual(width / 2 + margin);
        }
      }
      // The lines fill the area: the court is drawn at the size of the object.
      const points = shapes.flatMap(pointsOf);
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      const spanX = Math.max(...xs) - Math.min(...xs);
      const spanY = Math.max(...ys) - Math.min(...ys);
      // Goals may stand outside the line, never the court itself: the figure is the size of the area.
      expect(spanX, `${kind} length`).toBeGreaterThanOrEqual(length - 0.01);
      expect(spanX, `${kind} length`).toBeLessThanOrEqual(length + 2 * margin);
      expect(spanY, `${kind} width`).toBeGreaterThanOrEqual(width - 0.01);
      expect(spanY, `${kind} width`).toBeLessThanOrEqual(width + 2 * margin);
    }
  });

  it('keeps the football pitch exactly as it was', () => {
    const now = markingsFor('football', 105, 68);
    expect(now).toEqual(pitchMarkings(105, 68));
    expect(markingsFor(undefined, 105, 68)).toEqual(pitchMarkings(105, 68));
    expect(markingsFor('none', 105, 68)).toEqual([]);
  });

  it('knows the size of each game: a basketball arc is 6,75 m, a rink corner 8,5 m', () => {
    const basketball = markingsFor('basketball', 28, 15);
    const arcs = basketball.filter((s) => s.kind === 'arc');
    // Four: the centre circle and the free-throw circles (1,8 m) and the three-point arcs (6,75 m).
    const radii = arcs.map((s) => (s.kind === 'arc' ? +s.r.toFixed(3) : 0)).sort((a, b) => a - b);
    expect(radii).toContain(6.75);
    expect(radii).toContain(1.8);
    // Keys of 5,8 × 4,9 m on both ends: the inner edge of each key sits 8,2 m from the centre.
    const keys = basketball.filter((s) => s.kind === 'line' && s.close && s !== basketball[0]);
    expect(keys).toHaveLength(2);
    const xs = keys.flatMap((s) => (s.kind === 'line' ? s.points.map(([x]) => Math.abs(x)) : []));
    expect(Math.min(...xs)).toBeCloseTo(8.2, 6);

    const rink = markingsFor('ice-hockey', 60, 30);
    const corners = rink.filter((s) => s.kind === 'arc' && s.r === 8.5);
    expect(corners).toHaveLength(4);
    // The face-off circles: four end-zone ones and the centre one, 4,5 m.
    expect(rink.filter((s) => s.kind === 'arc' && s.r === 4.5)).toHaveLength(5);
  });

  it('scales a court down whole into a smaller area and never stretches an arc', () => {
    // A hall half the size of a basketball court: every point halves, so circles stay circles.
    const half = markingsFor('basketball', 14, 7.5);
    const full = markingsFor('basketball', 28, 15);
    expect(half).toHaveLength(full.length);
    for (const [k, shape] of half.entries()) {
      if (shape.kind !== 'arc') continue;
      const big = full[k];
      expect(big.kind).toBe('arc');
      if (big.kind !== 'arc') continue;
      expect(shape.r).toBeCloseTo(big.r / 2, 6);
    }
    // A big arena keeps the court at its true size: a handball court in the middle of 112 × 97.
    const arena = markingsFor('handball', 112, 97);
    const xs = arena.flatMap((s) => pointsOf(s).map(([x]) => Math.abs(x)));
    // The court with its goal boxes, not stretched over ninety-seven metres of arena.
    expect(Math.max(...xs)).toBeLessThanOrEqual(20.7);
    expect(Math.max(...xs)).toBeGreaterThan(20);
  });

  it('picks the underlay from the marking, then from the sport, then a football pitch', () => {
    expect(markingKind(undefined)).toBe('football');
    expect(markingKind('basketball')).toBe('basketball');
    expect(markingKind('hockey')).toBe('field-hockey');
    expect(markingKind('nonsense')).toBe('football');
    expect(markingOf({ marking: 'ice-hockey', sport: 'hockey' })).toBe('ice-hockey');
    expect(markingOf({ sport: 'tennis' })).toBe('tennis');
    expect(markingOf({})).toBe('football');
  });

  it('gives every ready-made object its own underlay, and the object keeps it', () => {
    const known = new Set<string>(MARKINGS.map((m) => m.id));
    for (const template of TEMPLATES) {
      expect(known.has(template.marking), template.id).toBe(true);
      expect(template.marking).not.toBe('none');
    }
    // Two objects of the same sport are told apart: grass hockey and ice hockey.
    const field = buildTemplate(TEMPLATES.find((t) => t.id === 'hockey-field')!);
    const ice = buildTemplate(TEMPLATES.find((t) => t.id === 'ice-rink')!);
    expect(field.marking).toBe('field-hockey');
    expect(ice.marking).toBe('ice-hockey');
    expect(buildTemplate(TEMPLATES.find((t) => t.id === 'basketball-28x15')!).marking).toBe('basketball');
  });
});

describe('underlay of one plane', () => {
  it('is the plane own choice, and the object underlay when it has none', () => {
    expect(markingOfPlane({ marking: 'football' }, { marking: 'volleyball' })).toBe('volleyball');
    expect(markingOfPlane({ marking: 'basketball' }, {})).toBe('basketball');
    // No choice anywhere: a pitch, as it has always been.
    expect(markingOfPlane({}, {})).toBe('football');
  });

  it('comes with a typical size, and the pool is not a pitch', () => {
    expect(markingOfSport('volleyball')).toBe('volleyball');
    expect(markingOfSport('hockey')).toBe('field-hockey');
    expect(markingOfSport('swimming')).toBe('pool');
    // A volleyball court is drawn at its own size, not squeezed to a football pitch.
    const court = markingsFor('volleyball', 18, 9);
    const pitch = markingsFor('football', 18, 9);
    expect(court.length).toBeGreaterThan(2);
    expect(court).not.toEqual(pitch);
    expect(markingName('volleyball')).toContain('Волейбол');
  });
});
