/**
 * Reads the line work of an ASCII DXF drawing: lines, polylines, arcs, circles, ellipses and
 * block inserts, flattened to straight segments. Texts, dimensions and hatches are ignored.
 */

export interface Drawing {
  /** x1 y1 x2 y2 per segment, in drawing units. */
  segments: number[];
  /** Full circles and arcs: centre and radius. */
  circles: [number, number, number][];
  /** Closed polylines. */
  loops: [number, number][][];
  /** Metres per drawing unit, if the file says. */
  unit?: number;
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

interface Entity {
  type: string;
  codes: [number, string][];
  /** VERTEX records of a POLYLINE. */
  vertices: Entity[];
}

const UNITS: Record<string, number> = { '1': 0.0254, '2': 0.3048, '4': 0.001, '5': 0.01, '6': 1, '14': 0.1 };
const RAD = Math.PI / 180;
const MAX_SEGMENTS = 300000;

export function parseDxf(text: string): Drawing {
  if (text.startsWith('AutoCAD Binary DXF')) throw new Error('Это двоичный DXF. Сохраните чертёж как «ASCII DXF».');
  if (/^AC10\d\d/.test(text)) throw new Error('Это DWG. Сохраните чертёж в формате DXF («Сохранить как» → DXF).');

  const lines = text.split(/\r\n|\n|\r/);
  const blocks = new Map<string, { base: [number, number]; entities: Entity[] }>();
  const entities: Entity[] = [];
  let unit: number | undefined;
  let section = '';
  let block: { base: [number, number]; entities: Entity[]; name: string } | null = null;
  let current: Entity | null = null;
  let polyline: Entity | null = null;
  let variable = '';

  const finish = () => {
    const e = current;
    current = null;
    if (!e) return;
    if (e.type === 'BLOCK') {
      const value = (code: number) => Number(e.codes.find((c) => c[0] === code)?.[1] ?? 0);
      block = { name: e.codes.find((c) => c[0] === 2)?.[1] ?? '', base: [value(10), value(20)], entities: [] };
      return;
    }
    if (e.type === 'ENDBLK') {
      if (block) blocks.set(block.name, block);
      block = null;
      return;
    }
    if (e.type === 'VERTEX') {
      polyline?.vertices.push(e);
      return;
    }
    if (e.type === 'SEQEND') {
      polyline = null;
      return;
    }
    if (section !== 'ENTITIES' && !block) return;
    (block ? block.entities : entities).push(e);
    polyline = e.type === 'POLYLINE' ? e : null;
  };

  let found = false;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    const value = lines[i + 1].trim();
    if (!Number.isInteger(code)) throw new Error('Файл не читается как DXF.');
    if (code === 0) {
      finish();
      if (value === 'SECTION') {
        found = true;
        section = '';
      } else if (value === 'ENDSEC') {
        section = '';
        polyline = null;
      } else if (value !== 'EOF') {
        current = { type: value, codes: [], vertices: [] };
      }
      continue;
    }
    const open = current as Entity | null;
    if (open) open.codes.push([code, value]);
    else if (code === 2 && !section) section = value;
    else if (section === 'HEADER') {
      if (code === 9) variable = value;
      else if (variable === '$INSUNITS') unit = UNITS[value];
    }
  }
  finish();
  if (!found) throw new Error('Файл не читается как DXF.');

  const out: Drawing = { segments: [], circles: [], loops: [], unit };
  for (const e of entities) draw(e, IDENTITY, out, blocks, 0);
  if (!out.segments.length) throw new Error('В чертеже нет линий.');
  return out;
}

const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

function path(out: Drawing, m: Matrix, points: [number, number][], closed: boolean) {
  const world = points.map(([x, y]) => apply(m, x, y));
  const count = closed ? world.length : world.length - 1;
  for (let k = 0; k < count && out.segments.length < 4 * MAX_SEGMENTS; k++) {
    const a = world[k];
    const b = world[(k + 1) % world.length];
    if (a[0] !== b[0] || a[1] !== b[1]) out.segments.push(a[0], a[1], b[0], b[1]);
  }
}

/** Points along an arc from angle `from` counter-clockwise by `sweep` (radians). */
const arcPoints = (cx: number, cy: number, r: number, from: number, sweep: number): [number, number][] => {
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / (5 * RAD)));
  return Array.from({ length: n + 1 }, (_, k) => [cx + r * Math.cos(from + (sweep * k) / n), cy + r * Math.sin(from + (sweep * k) / n)]);
};

/** A polyline whose segments may bulge into arcs (bulge = tan of a quarter of the arc's angle). */
function bulged(vertices: { x: number; y: number; bulge: number }[], closed: boolean): [number, number][] {
  const out: [number, number][] = [];
  const count = closed ? vertices.length : vertices.length - 1;
  for (let k = 0; k < count; k++) {
    const a = vertices[k];
    const b = vertices[(k + 1) % vertices.length];
    out.push([a.x, a.y]);
    if (!a.bulge) continue;
    const sweep = 4 * Math.atan(a.bulge);
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    if (!chord) continue;
    const r = chord / (2 * Math.sin(sweep / 2));
    const mid = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    const h = r * Math.cos(sweep / 2);
    const cx = (a.x + b.x) / 2 + h * Math.cos(mid);
    const cy = (a.y + b.y) / 2 + h * Math.sin(mid);
    const from = Math.atan2(a.y - cy, a.x - cx);
    out.push(...arcPoints(cx, cy, Math.abs(r), from, sweep).slice(1, -1));
  }
  if (!closed && vertices.length) out.push([vertices.at(-1)!.x, vertices.at(-1)!.y]);
  return out;
}

function draw(e: Entity, m: Matrix, out: Drawing, blocks: Map<string, { base: [number, number]; entities: Entity[] }>, depth: number) {
  const value = (code: number, fallback = 0) => {
    const hit = e.codes.find((c) => c[0] === code);
    return hit ? Number(hit[1]) : fallback;
  };
  if (value(67) === 1) return; // paper space
  // Objects drawn "from below" (extrusion −Z) have their X axis reversed.
  const flip: Matrix = value(230, 1) < 0 ? [-1, 0, 0, 1, 0, 0] : IDENTITY;
  const own = e.type === 'LINE' || e.type === 'ELLIPSE' ? m : multiply(m, flip);
  const similar = Math.abs(Math.hypot(own[0], own[1]) - Math.hypot(own[2], own[3])) < 1e-6 * Math.hypot(own[0], own[1]);

  if (e.type === 'LINE') {
    path(out, own, [[value(10), value(20)], [value(11), value(21)]], false);
  } else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
    const flags = value(70);
    if (e.type === 'POLYLINE' && flags & (16 | 64)) return; // meshes
    const vertices: { x: number; y: number; bulge: number }[] = [];
    if (e.type === 'LWPOLYLINE') {
      for (const [code, text] of e.codes) {
        if (code === 10) vertices.push({ x: Number(text), y: 0, bulge: 0 });
        else if (code === 20 && vertices.length) vertices[vertices.length - 1].y = Number(text);
        else if (code === 42 && vertices.length) vertices[vertices.length - 1].bulge = Number(text);
      }
    } else {
      for (const v of e.vertices) {
        const get = (code: number) => Number(v.codes.find((c) => c[0] === code)?.[1] ?? 0);
        vertices.push({ x: get(10), y: get(20), bulge: get(42) });
      }
    }
    if (vertices.length < 2) return;
    const closed = (flags & 1) === 1;
    const points = bulged(vertices, closed);
    path(out, own, points, closed);
    const first = vertices[0];
    const last = vertices.at(-1)!;
    const returns = Math.hypot(first.x - last.x, first.y - last.y) < 1e-6;
    if (closed || returns) out.loops.push((returns && !closed ? points.slice(0, -1) : points).map(([x, y]) => apply(own, x, y)));
  } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
    const [cx, cy, r] = [value(10), value(20), value(40)];
    const from = e.type === 'ARC' ? value(50) * RAD : 0;
    let sweep = e.type === 'ARC' ? (value(51) - value(50)) * RAD : 2 * Math.PI;
    if (sweep <= 0) sweep += 2 * Math.PI;
    path(out, own, arcPoints(cx, cy, r, from, sweep), false);
    if (similar) out.circles.push([...apply(own, cx, cy), r * Math.hypot(own[0], own[1])]);
  } else if (e.type === 'ELLIPSE') {
    const [cx, cy, ax, ay, ratio] = [value(10), value(20), value(11), value(21), value(40, 1)];
    const from = value(41);
    let sweep = value(42, 2 * Math.PI) - from;
    if (sweep <= 0) sweep += 2 * Math.PI;
    const side = value(230, 1) < 0 ? -1 : 1;
    const points = Array.from({ length: 73 }, (_, k): [number, number] => {
      const t = from + (sweep * k) / 72;
      return [cx + ax * Math.cos(t) - side * ay * ratio * Math.sin(t), cy + ay * Math.cos(t) + side * ax * ratio * Math.sin(t)];
    });
    path(out, own, points, false);
  } else if (e.type === 'INSERT') {
    const name = e.codes.find((c) => c[0] === 2)?.[1] ?? '';
    const block = blocks.get(name);
    if (!block || depth > 8) return;
    const angle = value(50) * RAD;
    const [sx, sy] = [value(41, 1), value(42, 1)];
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const columns = Math.min(50, Math.max(1, value(70, 1)));
    const rows = Math.min(50, Math.max(1, value(71, 1)));
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const dx = column * value(44);
        const dy = row * value(45);
        const place: Matrix = [
          cos * sx,
          sin * sx,
          -sin * sy,
          cos * sy,
          value(10) + cos * dx - sin * dy,
          value(20) + sin * dx + cos * dy,
        ];
        const local = multiply(place, [1, 0, 0, 1, -block.base[0], -block.base[1]]);
        const inner = multiply(multiply(m, flip), local);
        for (const child of block.entities) {
          if (out.segments.length >= 4 * MAX_SEGMENTS) return;
          draw(child, inner, out, blocks, depth + 1);
        }
      }
    }
  }
}
