/** Football (or small-sided) pitch markings in pitch-local metres, origin at the centre spot. */
export type Shape =
  | { kind: 'line'; points: [number, number][]; close?: boolean; dash?: boolean }
  | { kind: 'arc'; x: number; y: number; r: number; from: number; to: number; dash?: boolean }
  | { kind: 'dot'; x: number; y: number };

const PI = Math.PI;

const box = (x0: number, y0: number, x1: number, y1: number): Shape => ({
  kind: 'line',
  points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
  close: true,
});

export function pitchMarkings(length: number, width: number): Shape[] {
  const L = length / 2;
  const W = width / 2;
  const full = length >= 60;
  const circle = full ? 9.15 : Math.min(3, W / 3);
  const shapes: Shape[] = [
    box(-L, -W, L, W),
    { kind: 'line', points: [[0, -W], [0, W]] },
    { kind: 'arc', x: 0, y: 0, r: circle, from: 0, to: 2 * PI },
    { kind: 'dot', x: 0, y: 0 },
  ];
  for (const side of [-1, 1]) {
    const goalLine = side * L;
    const inward = (d: number) => goalLine - side * d;
    const goal = full ? 3.66 : 1.5;
    shapes.push(box(goalLine, -goal, goalLine + side * (full ? 2 : 1), goal));
    if (full) {
      const area = Math.min(20.16, W);
      const small = Math.min(9.16, W);
      shapes.push(box(inward(16.5), -area, goalLine, area), box(inward(5.5), -small, goalLine, small));
      shapes.push({ kind: 'dot', x: inward(11), y: 0 });
      const half = Math.acos(5.5 / 9.15);
      const facing = side > 0 ? PI : 0;
      shapes.push({ kind: 'arc', x: inward(11), y: 0, r: 9.15, from: facing - half, to: facing + half });
    } else {
      const r = Math.min(6, W - goal);
      const top = side > 0 ? [PI / 2, PI] : [0, PI / 2];
      const bottom = side > 0 ? [PI, 1.5 * PI] : [1.5 * PI, 2 * PI];
      shapes.push(
        { kind: 'arc', x: goalLine, y: goal, r, from: top[0], to: top[1] },
        { kind: 'arc', x: goalLine, y: -goal, r, from: bottom[0], to: bottom[1] },
        { kind: 'line', points: [[inward(r), -goal], [inward(r), goal]] },
        { kind: 'dot', x: inward(r), y: 0 },
      );
    }
    for (const up of [-1, 1]) {
      const start = side > 0 ? (up > 0 ? PI : PI / 2) : up > 0 ? 1.5 * PI : 0;
      shapes.push({ kind: 'arc', x: goalLine, y: up * W, r: full ? 1 : 0.25, from: start, to: start + PI / 2 });
    }
  }
  return shapes;
}

/* ---------------------------------------------------------------------------------------------
 * Underlays of the other sports and objects. Each court is written in its rule-book metres,
 * centred on the spot, with x along its length; `markingsFor` fits it into the lit area.
 * ------------------------------------------------------------------------------------------- */

export type MarkingKind =
  | 'football'
  | 'futsal'
  | 'handball'
  | 'basketball'
  | 'volleyball'
  | 'tennis'
  | 'badminton'
  | 'field-hockey'
  | 'rugby'
  | 'pool'
  | 'athletics'
  | 'ice-hockey'
  | 'universal'
  | 'none';

/** The underlays the user can choose, in the order of the list. */
export const MARKINGS: { id: MarkingKind; name: string }[] = [
  { id: 'football', name: 'Футбол 105 × 68' },
  { id: 'futsal', name: 'Мини-футбол 40 × 20' },
  { id: 'handball', name: 'Гандбол 40 × 20' },
  { id: 'basketball', name: 'Баскетбол 28 × 15' },
  { id: 'volleyball', name: 'Волейбол 18 × 9' },
  { id: 'tennis', name: 'Теннис 23,77 × 10,97' },
  { id: 'badminton', name: 'Бадминтон 13,4 × 6,1' },
  { id: 'field-hockey', name: 'Хоккей на траве 91,4 × 55' },
  { id: 'rugby', name: 'Регби 100 × 70' },
  { id: 'pool', name: 'Бассейн 50 × 25' },
  { id: 'athletics', name: 'Дорожка 400 м, 176,9 × 92,5' },
  { id: 'ice-hockey', name: 'Хоккейная площадка 60 × 30' },
  { id: 'universal', name: 'Универсальная 40 × 20' },
  { id: 'none', name: 'без разметки' },
];

/** Sizes the courts are written for, m: the area a project of this kind usually has. */
export const COURT: Record<Exclude<MarkingKind, 'none'>, [number, number]> = {
  football: [105, 68],
  futsal: [40, 20],
  handball: [40, 20],
  basketball: [28, 15],
  volleyball: [18, 9],
  tennis: [23.77, 10.97],
  badminton: [13.4, 6.1],
  'field-hockey': [91.4, 55],
  rugby: [100, 70],
  pool: [50, 25],
  athletics: [176.9, 92.5],
  'ice-hockey': [60, 30],
  universal: [40, 20],
};

/** The underlay of a project: its own choice first, then the sport, then a football pitch. */
export const markingOf = (p: { marking?: string; sport?: string }): MarkingKind => markingKind(p.marking ?? p.sport);
export const markingKind = (id?: string): MarkingKind =>
  MARKINGS.some((m) => m.id === id) ? (id as MarkingKind) : id === 'hockey' ? 'field-hockey' : 'football';

/** The underlay of one plane: its own choice, otherwise the one of the object. */
export const markingOfPlane = (project: { marking?: string }, grid: { marking?: string }): MarkingKind =>
  markingKind(grid.marking ?? project.marking);

/** A typical size from the list of sports carries its own underlay (`swimming` is the pool). */
export const markingOfSport = (id?: string): MarkingKind => (id === 'swimming' ? 'pool' : markingKind(id));

/** The name of a marking for the panel: «Волейбол 18 × 9». */
export const markingName = (id?: string): string => MARKINGS.find((m) => m.id === markingKind(id))?.name ?? '';

const seg = (points: [number, number][]): Shape => ({ kind: 'line', points });
const rect = (x0: number, y0: number, x1: number, y1: number): Shape => ({
  kind: 'line',
  points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
  close: true,
});
const dot = (x: number, y: number): Shape => ({ kind: 'dot', x, y });
const circle = (x: number, y: number, r: number): Shape => ({ kind: 'arc', x, y, r, from: 0, to: 2 * Math.PI });
const dashed = (shape: Shape): Shape => (shape.kind === 'dot' ? shape : { ...shape, dash: true });

/** A court's markings in its own metres; the half sizes are those of the rule book. */
function courtOf(kind: Exclude<MarkingKind, 'none'>): Shape[] {
  switch (kind) {
    case 'football':
      return pitchMarkings(COURT.football[0], COURT.football[1]);
    case 'futsal':
      return smallFootball({ goal: 1.5, area: 6, mark: 6 });
    case 'universal':
      return smallFootball({ goal: 1.5, area: 6, mark: 6, keys: true });
    case 'handball':
      return handballCourt();
    case 'basketball':
      return basketballCourt();
    case 'volleyball':
      return volleyballCourt();
    case 'tennis':
      return tennisCourt();
    case 'badminton':
      return badmintonCourt();
    case 'field-hockey':
      return hockeyField();
    case 'rugby':
      return rugbyField();
    case 'pool':
      return poolBaths();
    case 'athletics':
      return track();
    case 'ice-hockey':
      return rink();
  }
}

/**
 * The quarter circle of a goal area: it starts at the goalpost, beside the goal line, and ends on
 * the line that joins the two circles — always inside the court, never outside it.
 */
function goalQuarter(side: number, up: number, x: number, y: number, radius: number): Shape {
  const start = (up * Math.PI) / 2;
  const end = side > 0 ? (up > 0 ? Math.PI : -Math.PI) : 0;
  return { kind: 'arc', x, y, r: radius, from: start, to: end };
}

/** Mini-football and the universal court: the goal area is a pair of quarter circles 6 m out. */
function smallFootball({ goal, area, mark, keys }: { goal: number; area: number; mark: number; keys?: boolean }): Shape[] {
  const L2 = 20;
  const W2 = 10;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), seg([[-L2, 0], [L2, 0]]), circle(0, 0, 3), dot(0, 0)];
  for (const side of [-1, 1]) {
    const base = side * L2;
    const g = goal / 2;
    shapes.push(rect(base, -g, base + side * 0.8, g));
    shapes.push(dot(base - side * mark, 0));
    // Two quarter circles from the goalposts, joined by a straight line across.
    for (const up of [-1, 1]) shapes.push(goalQuarter(side, up, base, up * g, area));
    shapes.push(seg([[base - side * area, -g], [base - side * area, g]]));
    if (keys) {
      // The universal court carries basketball keys as well: one underlay, several games.
      shapes.push(rect(base, -2.45, base - side * 5.8, 2.45));
      shapes.push(circle(base - side * 5.8, 0, 1.8));
      const a = Math.atan2(6.6, 6.75 - 1.575 - 2.99 + 2.99);
      const mid = side > 0 ? Math.PI : 0;
      shapes.push({ kind: 'arc', x: base - side * 1.575, y: 0, r: 6.75, from: mid - a, to: mid + a });
    }
  }
  return shapes;
}

/** Handball: the 6 m goal area, the dashed 9 m free-throw line and the 7 m mark. */
function handballCourt(): Shape[] {
  const L2 = 20;
  const W2 = 10;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), seg([[-L2, 0], [L2, 0]])];
  for (const side of [-1, 1]) {
    const base = side * L2;
    shapes.push(rect(base, -1.5, base + side * 0.6, 1.5));
    shapes.push(dot(base - side * 7, 0));
    for (const [radius, dash] of [
      [6, false],
      [9, true],
    ] as const) {
      // The 9 m line is wider than the court is: it stops at the sideline, as it does on a real one.
      const cap = Math.asin(Math.min(1, (W2 - 1.5) / radius));
      for (const up of [-1, 1]) {
        const mid = side > 0 ? Math.PI : 0;
        const arc: Shape = { kind: 'arc', x: base, y: up * 1.5, r: radius, from: mid - up * cap, to: mid + up * cap };
        shapes.push(dash ? dashed(arc) : arc);
      }
      const join = seg([[base - side * radius, -1.5], [base - side * radius, 1.5]]);
      shapes.push(dash ? dashed(join) : join);
    }
  }
  return shapes;
}

/** Basketball: keys, free-throw circles, the 6,75 m arc and the backboards. */
function basketballCourt(): Shape[] {
  const L2 = 14;
  const W2 = 7.5;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), seg([[-L2, 0], [L2, 0]]), circle(0, 0, 1.8), dot(0, 0)];
  for (const side of [-1, 1]) {
    const base = side * L2;
    const key = 5.8;
    const ring = 1.575;
    const r3 = 6.75;
    const straight = 2.99;
    shapes.push(rect(base, -2.45, base - side * key, 2.45));
    shapes.push(circle(base - side * key, 0, 1.8));
    shapes.push(dot(base - side * ring, 0));
    shapes.push(seg([[base - side * 1.2, -0.9], [base - side * 1.2, 0.9]]));
    for (const up of [-1, 1]) shapes.push(seg([[base, up * 6.6], [base - side * straight, up * 6.6]]));
    // The arc between the two straight ends, bulging towards the middle of the court.
    const a = Math.atan2(6.6, Math.abs(straight - ring));
    const mid = side > 0 ? Math.PI : 0;
    shapes.push({ kind: 'arc', x: base - side * ring, y: 0, r: r3, from: mid - a, to: mid + a });
  }
  return shapes;
}

/** Volleyball: the net, the two attack lines 3 m from it and the service marks. */
function volleyballCourt(): Shape[] {
  const L2 = 9;
  const W2 = 4.5;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), dashed(seg([[0, -W2], [0, W2]]))];
  for (const side of [-1, 1]) shapes.push(seg([[side * 3, -W2], [side * 3, W2]]));
  // The service zone line at the end of each court, 20 cm inside the boundary.
  for (const side of [-1, 1]) shapes.push(seg([[side * (L2 - 0.2), -W2], [side * (L2 - 0.2), W2]]));
  return shapes;
}

/** Tennis: doubles court, singles sidelines, service lines, the centre service line and the net. */
function tennisCourt(): Shape[] {
  const L2 = 23.77 / 2;
  const W2 = 10.97 / 2;
  const singles = 8.23 / 2;
  const service = 6.4;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2)];
  for (const side of [-1, 1]) shapes.push(seg([[-L2, side * singles], [L2, side * singles]]));
  for (const side of [-1, 1]) shapes.push(seg([[side * service, -singles], [side * service, singles]]));
  shapes.push(seg([[-service, 0], [service, 0]]));
  shapes.push(dashed(seg([[0, -W2 - 0.9], [0, W2 + 0.9]])));
  return shapes;
}

/** Badminton: net, short service lines, doubles long service lines, singles sidelines. */
function badmintonCourt(): Shape[] {
  const L2 = 13.4 / 2;
  const W2 = 6.1 / 2;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), dashed(seg([[0, -W2], [0, W2]]))];
  for (const side of [-1, 1]) {
    shapes.push(seg([[side * 1.98, -W2], [side * 1.98, W2]]));
    shapes.push(seg([[side * (L2 - 0.76), -W2], [side * (L2 - 0.76), W2]]));
    shapes.push(seg([[0, side * 2.59], [side * (L2 - 0.76), side * 2.59]]));
  }
  shapes.push(seg([[0, -2.59], [0, 2.59]]));
  return shapes;
}

/** Field hockey: the 23 m lines, the 14,63 m shooting circles and the penalty spot. */
function hockeyField(): Shape[] {
  const L2 = 91.4 / 2;
  const W2 = 55 / 2;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), seg([[-L2, 0], [L2, 0]]), circle(0, 0, 5)];
  for (const side of [-1, 1]) {
    const base = side * L2;
    shapes.push(seg([[base - side * 22.9, -W2], [base - side * 22.9, W2]]));
    shapes.push(rect(base, -1.83, base + side * 0.6, 1.83));
    shapes.push(dot(base - side * 6.4, 0));
    for (const up of [-1, 1]) shapes.push(goalQuarter(side, up, base, up * 1.83, 14.63));
    shapes.push(seg([[base - side * 14.63, -1.83], [base - side * 14.63, 1.83]]));
  }
  return shapes;
}

/** Rugby: the 22 m and 10 m lines, the 5 m lines from touch and the dead-ball line. */
function rugbyField(): Shape[] {
  const L2 = 50;
  const W2 = 35;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2), seg([[-L2, 0], [L2, 0]])];
  for (const side of [-1, 1]) {
    shapes.push(seg([[side * 28, -W2], [side * 28, W2]]));
    shapes.push(seg([[side * 10, -W2], [side * 10, W2]]));
    shapes.push(dashed(seg([[side * 45, -W2], [side * 45, W2]])));
  }
  for (const up of [-1, 1]) shapes.push(dashed(seg([[-L2, up * 30], [L2, up * 30]])));
  return shapes;
}

/** A 50 m pool: ten lanes of 2,5 m and the 5 m flags. */
function poolBaths(): Shape[] {
  const L2 = 25;
  const W2 = 12.5;
  const shapes: Shape[] = [rect(-L2, -W2, L2, W2)];
  for (let k = 1; k < 10; k++) {
    const y = -W2 + k * 2.5;
    shapes.push(seg([[-L2, y], [L2, y]]));
  }
  for (const side of [-1, 1]) shapes.push(dashed(seg([[side * 5, -W2], [side * 5, W2]])));
  return shapes;
}

/** A 400 m track: the kerb and eight lane lines, 1,22 m apart, with the finish line. */
function track(): Shape[] {
  const straight = 84.39 / 2;
  const inner = 36.5;
  const lane = 1.22;
  const shapes: Shape[] = [];
  const lanePath = (r: number): [number, number][] => {
    const points: [number, number][] = [];
    // Along the top straight from the left bend to the right one, then the right bend, back, left bend.
    points.push([-straight, r]);
    points.push([straight, r]);
    for (let k = 1; k <= 12; k++) {
      const a = Math.PI / 2 - (Math.PI * k) / 12;
      points.push([straight + r * Math.cos(a), r * Math.sin(a)]);
    }
    points.push([-straight, -r]);
    for (let k = 1; k <= 12; k++) {
      const a = -Math.PI / 2 - (Math.PI * k) / 12;
      points.push([-straight + r * Math.cos(a), r * Math.sin(a)]);
    }
    points.push([-straight, r]);
    return points;
  };
  for (let k = 0; k <= 8; k++) shapes.push(seg(lanePath(inner + k * lane)));
  // The finish line across every lane, on the top straight.
  shapes.push(seg([[0, inner], [0, inner + 8 * lane]]));
  return shapes;
}

/** An ice rink: rounded corners of 8,5 m, the blue lines, the goals and the face-off circles. */
function rink(): Shape[] {
  const L2 = 30;
  const W2 = 15;
  const r = 8.5;
  const shapes: Shape[] = [];
  // The boards: four straights joined by four quarter circles.
  const at: [number, number][] = [
    [-L2 + r, W2],
    [L2 - r, W2],
  ];
  shapes.push(seg(at));
  shapes.push({ kind: 'arc', x: L2 - r, y: W2 - r, r, from: Math.PI / 2, to: 0 });
  shapes.push(seg([[L2, W2 - r], [L2, -W2 + r]]));
  shapes.push({ kind: 'arc', x: L2 - r, y: -W2 + r, r, from: 0, to: -Math.PI / 2 });
  shapes.push(seg([[L2 - r, -W2], [-L2 + r, -W2]]));
  shapes.push({ kind: 'arc', x: -L2 + r, y: -W2 + r, r, from: -Math.PI / 2, to: Math.PI });
  shapes.push(seg([[-L2, -W2 + r], [-L2, W2 - r]]));
  shapes.push({ kind: 'arc', x: -L2 + r, y: W2 - r, r, from: Math.PI, to: Math.PI / 2 });
  shapes.push(dashed(seg([[0, -W2], [0, W2]])));
  for (const side of [-1, 1]) {
    shapes.push(seg([[side * 10, -W2], [side * 10, W2]]));
    shapes.push(seg([[side * 26, -W2 + 2], [side * 26, W2 - 2]]));
    shapes.push(rect(side * 26, -0.9, side * 27.2, 0.9));
    for (const up of [-1, 1]) {
      const x = side * 20;
      const y = up * 7;
      shapes.push(circle(x, y, 4.5));
      shapes.push(dot(x, y));
    }
  }
  shapes.push(circle(0, 0, 4.5), dot(0, 0));
  return shapes;
}

/**
 * The underlay of an object: its court fitted into the lit area — at its true size when the area
 * is big enough, otherwise scaled down whole, so no arc ever turns into an ellipse.
 */
export function markingsFor(kind: string | undefined, length: number, width: number): Shape[] {
  const id = markingKind(kind);
  if (id === 'none') return [];
  const [courtLength, courtWidth] = COURT[id];
  const scale = Math.min(1, length / courtLength, width / courtWidth);
  if (id === 'football') return pitchMarkings(courtLength * scale, courtWidth * scale);
  return courtOf(id).map((shape) => scaleShape(shape, scale));
}

function scaleShape(shape: Shape, k: number): Shape {
  if (k === 1) return shape;
  if (shape.kind === 'dot') return { ...shape, x: shape.x * k, y: shape.y * k };
  if (shape.kind === 'arc') return { ...shape, x: shape.x * k, y: shape.y * k, r: shape.r * k };
  return { ...shape, points: shape.points.map(([x, y]) => [x * k, y * k] as [number, number]) };
}
