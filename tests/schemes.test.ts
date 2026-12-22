import { describe, expect, it } from 'vitest';
import type { Mast } from '../src/core/project';
import { mastSpot, SCHEMES } from '../src/core/schemes';

const pitch = { cx: 0, cy: 0, l: 105, w: 68 };
const mast = (x: number, y: number): Mast => ({ id: 'm', name: '', x, y, h: 30 });

describe('схемы наведения', () => {
  it('в библиотеке есть несколько разных приёмов с пояснениями', () => {
    expect(SCHEMES.length).toBeGreaterThanOrEqual(4);
    for (const s of SCHEMES) {
      expect(s.name.length).toBeGreaterThan(3);
      expect(s.note.length).toBeGreaterThan(20);
    }
    expect(new Set(SCHEMES.map((s) => s.id)).size).toBe(SCHEMES.length);
  });

  it('угловая мачта наводит прожекторы в противоположный квадрант', () => {
    const spot = mastSpot(mast(60, 42), pitch);
    expect(spot).toMatchObject({ sx: 1, sy: 1 });
    const scheme = SCHEMES.find((s) => s.id === 'far-grid')!;
    for (let i = 0; i < 12; i++) {
      const [fx, fy] = scheme.aim(spot, i, 12);
      expect(fx).toBeLessThanOrEqual(0);
      expect(fy).toBeLessThanOrEqual(0);
      expect(Math.abs(fx)).toBeLessThanOrEqual(1);
      expect(Math.abs(fy)).toBeLessThanOrEqual(1);
    }
  });

  it('зеркальные мачты получают зеркальные точки', () => {
    const right = mastSpot(mast(60, 42), pitch);
    const left = mastSpot(mast(-60, 42), pitch);
    for (const s of SCHEMES) {
      for (let i = 0; i < 6; i++) {
        const [ax, ay] = s.aim(right, i, 6);
        const [bx, by] = s.aim(left, i, 6);
        expect(bx).toBeCloseTo(-ax, 6);
        expect(by).toBeCloseTo(ay, 6);
      }
    }
  });

  it('мачта сбоку светит на дальнюю от неё половину', () => {
    const spot = mastSpot(mast(20, -40), pitch);
    expect(spot.outY).toBe(true);
    expect(spot.outX).toBe(false);
    for (const s of SCHEMES.filter((x) => x.id !== 'all' && x.id !== 'centre')) {
      for (let i = 0; i < 8; i++) expect(s.aim(spot, i, 8)[1]).toBeGreaterThanOrEqual(0);
    }
  });

  it('каждый прожектор получает своё место в области', () => {
    const spot = mastSpot(mast(60, 42), pitch);
    for (const s of SCHEMES) {
      const aims = Array.from({ length: 9 }, (_, i) => s.aim(spot, i, 9).map((v) => v.toFixed(4)).join());
      expect(new Set(aims).size).toBeGreaterThanOrEqual(7);
    }
  });

  it('на мачте без выраженной стороны схема всё равно даёт точки в пределах поля', () => {
    const spot = mastSpot(mast(0, 0), pitch);
    for (const s of SCHEMES) {
      for (let i = 0; i < 4; i++) {
        const [fx, fy] = s.aim(spot, i, 4);
        expect(Number.isFinite(fx) && Number.isFinite(fy)).toBe(true);
        expect(Math.abs(fx)).toBeLessThanOrEqual(1);
        expect(Math.abs(fy)).toBeLessThanOrEqual(1);
      }
    }
  });
});
