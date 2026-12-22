import { describe, expect, it } from 'vitest';
import { parseDxf } from '../src/drawing/dxf';
import { findPitches, footprints, underlay } from '../src/drawing/findPitch';

const pairs = (...items: (string | number)[]) => items.join('\n');
const section = (name: string, ...body: string[]) => pairs(0, 'SECTION', 2, name, ...body, 0, 'ENDSEC');
const line = (x1: number, y1: number, x2: number, y2: number) => pairs(0, 'LINE', 8, '0', 10, x1, 20, y1, 11, x2, 21, y2);
const circle = (x: number, y: number, r: number) => pairs(0, 'CIRCLE', 8, '0', 10, x, 20, y, 40, r);
const box = (x0: number, y0: number, x1: number, y1: number) =>
  pairs(0, 'LWPOLYLINE', 90, 4, 70, 1, 10, x0, 20, y0, 10, x1, 20, y0, 10, x1, 20, y1, 10, x0, 20, y1);

/** A 105 × 68 m pitch with markings around the origin, in units of `m` per metre. */
function pitch(m: number) {
  const [L, W] = [52.5 * m, 34 * m];
  return [
    line(-L, -W, L, -W),
    line(L, -W, L, W),
    line(L, W, -L, W),
    line(-L, W, -L, -W),
    line(0, -W, 0, W),
    circle(0, 0, 9.15 * m),
    box(-L, -20.16 * m, -L + 16.5 * m, 20.16 * m),
    box(L - 16.5 * m, -20.16 * m, L, 20.16 * m),
    // A grandstand and a changing-room building beside the pitch must not win.
    box(-50 * m, W + 8 * m, 50 * m, W + 18 * m),
    box(L + 20 * m, -20 * m, L + 45 * m, 20 * m),
  ].join('\n');
}

const file = (header: string[], blocks: string[], entities: string[]) =>
  pairs(...(header.length ? [section('HEADER', ...header)] : []), section('BLOCKS', ...blocks), section('ENTITIES', ...entities), 0, 'EOF');

describe('DXF drawings', () => {
  it('finds a pitch drawn in millimetres inside a rotated block', () => {
    const block = pairs(0, 'BLOCK', 8, '0', 2, 'FIELD', 70, 0, 10, 0, 20, 0, pitch(1000), 0, 'ENDBLK');
    const insert = pairs(0, 'INSERT', 8, '0', 2, 'FIELD', 10, 250000, 20, 80000, 50, 17);
    const drawing = parseDxf(file([pairs(9, '$INSUNITS', 70, 4)], [block], [insert]));
    expect(drawing.unit).toBe(0.001);
    const [best] = findPitches(drawing);
    expect(best.unit).toBe(0.001);
    expect([best.length, best.width]).toEqual([expect.closeTo(105, 1), expect.closeTo(68, 1)]);
    expect([best.cx, best.cy]).toEqual([expect.closeTo(250000, -2), expect.closeTo(80000, -2)]);
    expect((((best.angle * 180) / Math.PI) % 180 + 180) % 180).toBeCloseTo(17, 1);
    expect(best.marks).toEqual(['средняя линия', 'центральный круг', 'штрафные площади']);
    const lines = underlay(drawing, best);
    expect(Math.max(...lines.filter((_, k) => k % 2 === 0).map(Math.abs))).toBeLessThan(160);
    // The touchline now runs along X, 34 m from the centre.
    const touch = [];
    for (let k = 0; k < lines.length; k += 4) if (Math.abs(lines[k + 2] - lines[k]) > 104) touch.push(lines[k + 1]);
    expect(touch.map((y) => Math.round(Math.abs(y)))).toEqual([34, 34]);
  });

  it('does not offer the halves of a marked pitch as pitches of their own', () => {
    const found = findPitches(parseDxf(file([pairs(9, '$INSUNITS', 70, 6)], [], [pitch(1)])));
    expect(found[0].marks).toContain('средняя линия');
    for (const c of found.slice(1)) expect(c.marks.length > 0 || Math.hypot(c.cx, c.cy) > 34).toBe(true);
  });

  it('finds the blocks around a pitch as solids that can shade it', () => {
    const drawing = parseDxf(file([pairs(9, '$INSUNITS', 70, 6)], [], [pitch(1)]));
    const [best] = findPitches(drawing);
    const boxes = footprints(drawing, best);
    // The grandstand beyond one touchline and the building behind the goal, not the pitch itself.
    expect(boxes).toHaveLength(2);
    expect(boxes.every((b) => b.h === 0)).toBe(true);
    const sizes = boxes.map((b) => [Math.round(b.w), Math.round(b.d)].sort((x, y) => x - y)).sort((a, b) => a[0] - b[0]);
    expect(sizes).toEqual([[10, 100], [25, 40]]);
    // Nothing from the pitch itself: every solid stands outside it.
    for (const b of boxes) expect(Math.abs(b.x) > best.length / 2 || Math.abs(b.y) > best.width / 2).toBe(true);
  });

  it('reads blocks drawn as four plain lines, not only as closed polylines', () => {
    const drawn = [
      line(-52.5, -34, 52.5, -34),
      line(52.5, -34, 52.5, 34),
      line(52.5, 34, -52.5, 34),
      line(-52.5, 34, -52.5, -34),
      // A hall behind the far touchline.
      line(-30, 45, 30, 45),
      line(30, 45, 30, 60),
      line(30, 60, -30, 60),
      line(-30, 60, -30, 45),
    ].join('\n');
    const drawing = parseDxf(file([pairs(9, '$INSUNITS', 70, 6)], [], [drawn]));
    const [best] = findPitches(drawing);
    const boxes = footprints(drawing, best);
    expect(boxes).toHaveLength(1);
    expect([Math.round(boxes[0].w), Math.round(boxes[0].d)].sort((a, b) => a - b)).toEqual([15, 60]);
    expect(Math.round(boxes[0].y)).toBe(53);
  });

  it('guesses metres when the file states no units, with the long side upright', () => {
    const turned = pairs(0, 'BLOCK', 8, '0', 2, 'F', 70, 0, 10, 0, 20, 0, pitch(1), 0, 'ENDBLK');
    const insert = pairs(0, 'INSERT', 8, '0', 2, 'F', 10, 10, 20, 20, 50, 90);
    const [best] = findPitches(parseDxf(file([], [turned], [insert])));
    expect(best.unit).toBe(1);
    expect([best.length, best.width]).toEqual([expect.closeTo(105, 1), expect.closeTo(68, 1)]);
    expect((((best.angle * 180) / Math.PI) % 180 + 180) % 180).toBeCloseTo(90, 1);
  });

  it('reads a mini pitch drawn as one polyline', () => {
    const drawing = parseDxf(file([], [], [box(0, 0, 42, 22), line(21, 0, 21, 22), circle(21, 11, 3)]));
    const [best] = findPitches(drawing);
    expect([best.length, best.width, best.cx, best.cy]).toEqual([42, 22, 21, 11].map((v) => expect.closeTo(v, 1)));
  });

  it('explains what it cannot read', () => {
    expect(() => parseDxf('AC1032\0\0')).toThrow('DWG');
    expect(() => parseDxf('%PDF-1.7')).toThrow('DXF');
    expect(() => parseDxf(file([], [], []))).toThrow('нет линий');
  });
});
