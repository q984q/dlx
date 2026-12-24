/** Finds football pitches in a drawing: rectangles of a plausible size, ranked by their markings. */
import type { Building } from '../model';
import type { Drawing } from './dxf';

export interface PitchCandidate {
  /** Centre in drawing units. */
  cx: number;
  cy: number;
  /** Direction of the long side, radians. */
  angle: number;
  /** Metres. */
  length: number;
  width: number;
  /** Metres per drawing unit assumed. */
  unit: number;
  score: number;
  /** What was recognised, for the user. */
  marks: string[];
}

interface Line {
  /** Position across the line and its extent along it. */
  at: number;
  from: number;
  to: number;
}

const DEG = 180 / Math.PI;

/** Usual directions of the drawing's lines, mod 90°, most frequent first. */
function directions(segments: number[]): number[] {
  const bins = new Float64Array(180);
  for (let k = 0; k < segments.length; k += 4) {
    const dx = segments[k + 2] - segments[k];
    const dy = segments[k + 3] - segments[k + 1];
    const a = ((Math.atan2(dy, dx) * DEG) % 90 + 90) % 90;
    bins[Math.round(a * 2) % 180] += Math.hypot(dx, dy);
  }
  const order = [...bins.keys()].sort((a, b) => bins[b] - bins[a]);
  const chosen: number[] = [];
  for (const bin of order) {
    if (chosen.length >= 4 || bins[bin] < bins[order[0]] * 0.05) break;
    if (chosen.every((c) => Math.min(Math.abs(c - bin), 180 - Math.abs(c - bin)) > 4)) chosen.push(bin);
  }
  // Refine each to the length-weighted mean of its neighbourhood.
  return chosen.map((bin) => {
    let sum = 0;
    let weight = 0;
    for (let k = 0; k < segments.length; k += 4) {
      const dx = segments[k + 2] - segments[k];
      const dy = segments[k + 3] - segments[k + 1];
      let d = ((((Math.atan2(dy, dx) * DEG - bin / 2) % 90) + 135) % 90) - 45;
      if (Math.abs(d) > 1) continue;
      const w = Math.hypot(dx, dy);
      d *= w;
      sum += d;
      weight += w;
    }
    return (bin / 2 + (weight ? sum / weight : 0)) / DEG;
  });
}

/** Joins pieces that lie on one line and touch. */
function merge(pieces: Line[], tolerance: number): Line[] {
  pieces.sort((a, b) => a.at - b.at);
  const out: Line[] = [];
  for (let i = 0; i < pieces.length; ) {
    let j = i + 1;
    while (j < pieces.length && pieces[j].at - pieces[j - 1].at <= tolerance) j++;
    const group = pieces.slice(i, j).sort((a, b) => a.from - b.from);
    const at = group.reduce((s, p) => s + p.at, 0) / group.length;
    let { from, to } = group[0];
    for (const p of group.slice(1)) {
      if (p.from <= to + tolerance) to = Math.max(to, p.to);
      else {
        out.push({ at, from, to });
        ({ from, to } = p);
      }
    }
    out.push({ at, from, to });
    i = j;
  }
  return out;
}

const covers = (line: Line, from: number, to: number, slack: number) => line.from <= from + slack && line.to >= to - slack;

/** Rectangles (in the rotated frame) whose four sides are all drawn. */
function rectangles(horizontal: Line[], vertical: Line[], unit: number) {
  const m = 1 / unit;
  const slack = 0.6 * m;
  const long = horizontal.filter((l) => l.to - l.from >= 14 * m).slice(0, 600);
  const tall = vertical.filter((l) => l.to - l.from >= 14 * m).slice(0, 600);
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const low of long) {
    for (const high of long) {
      const height = high.at - low.at;
      if (height < 14 * m || height > 125 * m) continue;
      const from = Math.max(low.from, high.from);
      const to = Math.min(low.to, high.to);
      if (to - from < 14 * m) continue;
      const sides = tall.filter((v) => v.at >= from - slack && v.at <= to + slack && covers(v, low.at, high.at, slack));
      for (const left of sides) {
        for (const right of sides) {
          const width = right.at - left.at;
          if (width < 14 * m || width > 125 * m) continue;
          const [a, b] = [Math.max(width, height) * unit, Math.min(width, height) * unit];
          if (a >= 20 && b >= 14 && b <= 95 && a / b >= 1.2 && a / b <= 2.3) out.push({ x0: left.at, x1: right.at, y0: low.at, y1: high.at });
          if (out.length > 4000) return out;
        }
      }
    }
  }
  return out;
}

/** Sizes people actually build; a rectangle near one of them is likelier a pitch. */
const SIZES = [[105, 68], [100, 64], [110, 75], [90, 60], [90, 45], [60, 40], [42, 22], [40, 20], [50, 30]];

function assess(
  rect: { x0: number; x1: number; y0: number; y1: number },
  horizontal: Line[],
  vertical: Line[],
  circles: [number, number, number][],
  unit: number,
) {
  const m = 1 / unit;
  const slack = 0.6 * m;
  const w = rect.x1 - rect.x0;
  const h = rect.y1 - rect.y0;
  const wide = w >= h;
  const length = Math.max(w, h) * unit;
  const width = Math.min(w, h) * unit;
  const cx = (rect.x0 + rect.x1) / 2;
  const cy = (rect.y0 + rect.y1) / 2;
  const marks: string[] = [];
  let score = 0;

  const near = Math.min(...SIZES.map(([a, b]) => Math.hypot(length - a, width - b)));
  score += Math.max(0, 4 - near / 3);
  const full = length >= 90 && length <= 120 && width >= 45 && width <= 90;
  if (full) score += 2;

  // Lines across the long side at a given distance from the centre, spanning at least `span`.
  const across = wide ? vertical : horizontal;
  const centre = wide ? cx : cy;
  const middle = wide ? cy : cx;
  const hasAcross = (offset: number, span: number) =>
    across.some((l) => Math.abs(l.at - centre - offset) <= slack && covers(l, middle - (span / 2) * m, middle + (span / 2) * m, slack));
  if (hasAcross(0, width)) {
    score += 4;
    marks.push('средняя линия');
  }
  const big = length >= 60;
  const circle = circles.find(
    ([x, y, r]) => Math.hypot(x - cx, y - cy) <= m && (big ? Math.abs(r * unit - 9.15) < 0.8 : r * unit > 1.5 && r * unit < width / 2),
  );
  if (circle) {
    score += 4;
    marks.push('центральный круг');
  }
  if (big) {
    const half = (length / 2) * m;
    const boxes = [-1, 1].filter((s) => hasAcross(s * (half - 16.5 * m), Math.min(40.32, width - 1))).length;
    if (boxes) {
      score += 2 * boxes;
      marks.push('штрафные площади');
    }
  }
  return { length, width, cx, cy, wide, score, marks };
}

export function findPitches(drawing: Drawing): PitchCandidate[] {
  // The declared unit first; drawings often declare the wrong one, so the usual others too.
  const units = [...new Set([drawing.unit, 0.001, 1, 0.01, 0.1].filter((u): u is number => !!u))];
  const angles = directions(drawing.segments);
  const found: PitchCandidate[] = [];
  for (const angle of angles) {
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const turn = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos];
    const circles = drawing.circles.map(([x, y, r]): [number, number, number] => [...turn(x, y), r]);
    for (const unit of units) {
      const m = 1 / unit;
      const horizontal: Line[] = [];
      const vertical: Line[] = [];
      for (let k = 0; k < drawing.segments.length; k += 4) {
        const [ax, ay] = turn(drawing.segments[k], drawing.segments[k + 1]);
        const [bx, by] = turn(drawing.segments[k + 2], drawing.segments[k + 3]);
        const dx = Math.abs(bx - ax);
        const dy = Math.abs(by - ay);
        if (Math.hypot(dx, dy) < 0.3 * m) continue;
        if (dy <= 0.015 * dx) horizontal.push({ at: (ay + by) / 2, from: Math.min(ax, bx), to: Math.max(ax, bx) });
        else if (dx <= 0.015 * dy) vertical.push({ at: (ax + bx) / 2, from: Math.min(ay, by), to: Math.max(ay, by) });
      }
      const h = merge(horizontal, 0.25 * m);
      const v = merge(vertical, 0.25 * m);
      for (const rect of rectangles(h, v, unit)) {
        const a = assess(rect, h, v, circles, unit);
        // Back from the rotated frame to drawing coordinates.
        const x = a.cx * cos + a.cy * sin;
        const y = -a.cx * sin + a.cy * cos;
        found.push({
          cx: x,
          cy: y,
          angle: angle + (a.wide ? 0 : Math.PI / 2),
          length: a.length,
          width: a.width,
          unit,
          // A declared unit is a hint in its favour.
          score: a.score + (unit === drawing.unit ? 1 : 0),
          marks: a.marks,
        });
      }
    }
  }
  found.sort((a, b) => b.score - a.score || b.length * b.width - a.length * a.width);
  // Unmarked rectangles inside a marked pitch are its halves and boxes, not pitches of their own.
  const marked = found.filter((c) => c.marks.length);
  const partOf = (c: PitchCandidate, m: PitchCandidate) => {
    const dx = (c.cx - m.cx) * m.unit;
    const dy = (c.cy - m.cy) * m.unit;
    const along = Math.abs(dx * Math.cos(m.angle) + dy * Math.sin(m.angle));
    const across = Math.abs(dy * Math.cos(m.angle) - dx * Math.sin(m.angle));
    return c.unit === m.unit && along <= m.length / 2 && across <= m.width / 2 && c.length * c.width < 0.9 * m.length * m.width;
  };
  const unique: PitchCandidate[] = [];
  for (const c of found) {
    if (!c.marks.length && marked.some((m) => partOf(c, m))) continue;
    const same = unique.some(
      (u) => Math.hypot((u.cx - c.cx) * u.unit, (u.cy - c.cy) * u.unit) < 2 && Math.abs(u.length - c.length) < 3 && Math.abs(u.width - c.width) < 3,
    );
    if (!same) unique.push(c);
    if (unique.length === 5) break;
  }
  return unique;
}

/** The drawing's segments in metres, with the chosen pitch centred on the origin along X. */
export function underlay(drawing: Drawing, pitch: PitchCandidate, limit = 12000): number[] {
  const cos = Math.cos(-pitch.angle);
  const sin = Math.sin(-pitch.angle);
  const reach = Math.max(150, pitch.length * 1.6);
  const out: { length: number; line: number[] }[] = [];
  for (let k = 0; k < drawing.segments.length; k += 4) {
    const line: number[] = [];
    for (let e = 0; e < 4; e += 2) {
      const x = (drawing.segments[k + e] - pitch.cx) * pitch.unit;
      const y = (drawing.segments[k + e + 1] - pitch.cy) * pitch.unit;
      line.push(Math.round((x * cos - y * sin) * 100) / 100, Math.round((x * sin + y * cos) * 100) / 100);
    }
    if (line.every((v) => Math.abs(v) <= reach)) out.push({ length: Math.hypot(line[2] - line[0], line[3] - line[1]), line });
  }
  out.sort((a, b) => b.length - a.length);
  return out.slice(0, limit).flatMap((o) => o.line);
}

/**
 * Closed blocks of a drawing that could stand around the pitch and shade it: closed polylines and
 * rectangles made of four lines, outside the pitch itself, turned into boxes in the pitch frame.
 * Heights are left at zero, for the user to set.
 */
export function footprints(drawing: Drawing, pitch: PitchCandidate, limit = 40): Building[] {
  const cos = Math.cos(-pitch.angle);
  const sin = Math.sin(-pitch.angle);
  const reach = Math.max(60, pitch.length * 0.9);
  const halfLength = pitch.length / 2 + 1;
  const halfWidth = pitch.width / 2 + 1;
  const toLocal = (x: number, y: number): [number, number] => {
    const dx = (x - pitch.cx) * pitch.unit;
    const dy = (y - pitch.cy) * pitch.unit;
    return [dx * cos - dy * sin, dx * sin + dy * cos];
  };
  /** True when the block stands clear of the pitch and near enough to matter. */
  const aside = (xs: number[], ys: number[]) => {
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (x0 > -halfLength && x1 < halfLength && y0 > -halfWidth && y1 < halfWidth) return false; // the pitch
    if (x1 < -reach || x0 > reach || y1 < -reach || y0 > reach) return false;
    return !(x0 < halfLength && x1 > -halfLength && y0 < halfWidth && y1 > -halfWidth);
  };
  const area = (points: [number, number][]) =>
    Math.abs(
      points.reduce((sum, [x, y], k) => {
        const [x2, y2] = points[(k + 1) % points.length];
        return sum + x * y2 - x2 * y;
      }, 0),
    ) / 2;

  const loops: [number, number][][] = drawing.loops.map((loop) => loop.map(([x, y]) => toLocal(x, y)));
  const segments: number[] = [];
  // A block may reach past the limit, but its lines are all needed to close it.
  const near = reach * 1.6;
  for (let k = 0; k < drawing.segments.length; k += 4) {
    const [ax, ay] = toLocal(drawing.segments[k], drawing.segments[k + 1]);
    const [bx, by] = toLocal(drawing.segments[k + 2], drawing.segments[k + 3]);
    if (Math.abs(ax) > near || Math.abs(bx) > near || Math.abs(ay) > near || Math.abs(by) > near) continue;
    segments.push(ax, ay, bx, by);
  }
  loops.push(...quads(segments));

  const boxes: { box: Building; area: number }[] = [];
  for (const points of loops) {
    if (points.length < 4 || points.length > 40) continue;
    const a = area(points);
    if (a < 20 || a > 20000) continue;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    if (!aside(xs, ys)) continue;
    // The longest side gives the orientation of the box.
    let best = 0;
    let angle = 0;
    for (let k = 0; k < points.length; k++) {
      const [ax, ay] = points[k];
      const [bx, by] = points[(k + 1) % points.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len > best) {
        best = len;
        angle = Math.atan2(by - ay, bx - ax);
      }
    }
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const [mx, my] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const local = points.map(([x, y]) => [(x - mx) * c - (y - my) * s, (x - mx) * s + (y - my) * c]);
    const us = local.map((p) => p[0]);
    const vs = local.map((p) => p[1]);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    const [w, d] = [u1 - u0, v1 - v0];
    if (w < 3 || d < 3 || w > 120 || d > 120) continue;
    const [cu, cv] = [(u0 + u1) / 2, (v0 + v1) / 2];
    boxes.push({
      area: w * d,
      box: {
        x: Math.round((mx + cu * Math.cos(angle) - cv * Math.sin(angle)) * 100) / 100,
        y: Math.round((my + cu * Math.sin(angle) + cv * Math.cos(angle)) * 100) / 100,
        angle: Math.round(angle * 10000) / 10000,
        w: Math.round(w * 10) / 10,
        d: Math.round(d * 10) / 10,
        h: 0,
      },
    });
  }
  boxes.sort((a, b) => b.area - a.area);
  const kept: Building[] = [];
  for (const { box } of boxes) {
    if (kept.some((k) => Math.hypot(k.x - box.x, k.y - box.y) < 1.5 && Math.abs(k.w - box.w) < 1.5 && Math.abs(k.d - box.d) < 1.5)) continue;
    kept.push(box);
    if (kept.length >= limit) break;
  }
  return kept;
}

/** Rectangles drawn as four separate lines: closed four-step walks in the line soup, near square. */
function quads(segments: number[], budget = 6000): [number, number][][] {
  const step = Math.min(1, segments.length / 4 / budget);
  const key = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const at = new Map<string, [number, number]>();
  const ends = new Map<string, Set<string>>();
  const edges: [string, string][] = [];
  for (let k = 0; k < segments.length; k += 4) {
    const a = key(segments[k], segments[k + 1]);
    const b = key(segments[k + 2], segments[k + 3]);
    if (a === b) continue;
    at.set(a, [segments[k], segments[k + 1]]);
    at.set(b, [segments[k + 2], segments[k + 3]]);
    if (!ends.has(a)) ends.set(a, new Set());
    if (!ends.has(b)) ends.set(b, new Set());
    ends.get(a)!.add(b);
    ends.get(b)!.add(a);
    edges.push([a, b]);
  }
  void step;
  const point = (k: string) => at.get(k)!;
  const seen = new Set<string>();
  const out: [number, number][][] = [];
  for (const [a, b] of edges) {
    const fromB = ends.get(b);
    const fromA = ends.get(a);
    if (!fromB || !fromA || fromB.size > 8 || fromA.size > 8) continue;
    for (const c of fromB) {
      if (c === a) continue;
      for (const d of fromA) {
        if (d === b || d === c) continue;
        if (!ends.get(c)?.has(d)) continue;
        const ring = [a, b, c, d].sort().join('|');
        if (seen.has(ring)) continue;
        seen.add(ring);
        const points = [a, b, c, d].map(point);
        // A rectangle: four right angles, give or take.
        let square = true;
        for (let k = 0; k < 4 && square; k++) {
          const p = points[k];
          const q = points[(k + 1) % 4];
          const r = points[(k + 2) % 4];
          const [ux, uy] = [q[0] - p[0], q[1] - p[1]];
          const [vx, vy] = [r[0] - q[0], r[1] - q[1]];
          const cosine = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
          if (Math.abs(cosine) > 0.26) square = false; // worse than ~15° off a right angle
        }
        if (square) out.push(points);
      }
    }
  }
  return out;
}
