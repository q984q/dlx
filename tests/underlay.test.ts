import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import {
  calibratedScale,
  fitUnderlay,
  fromDrawing,
  toDrawing,
  scaleAbout,
  underlayBounds,
  underlayCorners,
  underlayHolds,
  underlayOrigin,
  underlayWidth,
  type Underlay,
} from '../src/core/underlay';
import { FILES, load } from './files';

const base = (): Underlay => ({
  image: 'data:image/png;base64,AA',
  width: 1000,
  height: 500,
  mPerPx: 0.2,
  cx: 0,
  cy: 0,
  rotation: 0,
  opacity: 0.5,
  visible: true,
});

describe('подложка плана', () => {
  it('по умолчанию ложится по центру поля и вписана в участок', () => {
    const lib = load(FILES.taraz);
    const project = createProject(
      {
        name: 't',
        l: 105,
        w: 68,
        layout: 'sides4',
        offset: 16,
        height: 20,
        type: lib.types[0]!,
        perMast: 10,
        normId: 'en-1',
        maintenance: 0.8,
      },
      lib.types,
    );
    const u = fitUnderlay(project, { data: 'data:image/png;base64,AA', width: 1000, height: 500 });
    expect(u.cx).toBe(project.pitch.cx);
    expect(u.cy).toBe(project.pitch.cy);
    // Пропорции картинки сохраняются: 2:1.
    expect(u.width * u.mPerPx).toBeCloseTo(2 * (u.height * u.mPerPx), 9);
    // По умолчанию подложка занимает участок по ширине.
    expect(u.width * u.mPerPx).toBeCloseTo(project.ground.l, 9);
  });

  it('размер и ширина считаются от масштаба', () => {
    const u = base();
    expect(underlayWidth(u)).toBeCloseTo(200, 9);
    const b = underlayBounds(u);
    expect(b.x1 - b.x0).toBeCloseTo(200, 9);
    expect(b.y1 - b.y0).toBeCloseTo(100, 9);
  });

  it('калибровка по двум точкам даёт новый масштаб', () => {
    const u = base();
    // Сейчас между точками 50 м, на самом деле 100 — масштаб должен удвоиться.
    expect(calibratedScale(u, [0, 0], [50, 0], 100)).toBeCloseTo(0.4, 9);
    // Совпадение оставляет масштаб как есть.
    expect(calibratedScale(u, [0, 0], [50, 0], 50)).toBeCloseTo(0.2, 9);
    // Нулевая длина ничего не ломает.
    expect(calibratedScale(u, [0, 0], [0, 0], 100)).toBeCloseTo(0.2, 9);
  });

  it('масштаб меняется вокруг опорной точки', () => {
    const u = { ...base(), cx: 30, cy: 10 };
    const next = scaleAbout(u, [10, 0], 0.4);
    expect(next.mPerPx).toBeCloseTo(0.4, 9);
    // Точка калибровки остаётся на месте.
    expect(next.cx - 10).toBeCloseTo((u.cx - 10) * 2, 9);
    expect(next.cy).toBeCloseTo(20, 9);
  });

  it('поворот меняет габарит, а попадание считается с его учётом', () => {
    const u = { ...base(), rotation: 90 };
    const b = underlayBounds(u);
    expect(b.x1 - b.x0).toBeCloseTo(100, 9);
    expect(b.y1 - b.y0).toBeCloseTo(200, 9);
    const corners = underlayCorners(u);
    expect(corners).toHaveLength(4);
    // Незавёрнутая подложка 200 × 100: точка (90, 0) внутри, (90, 60) — уже нет.
    expect(underlayHolds(base(), 90, 0)).toBe(true);
    expect(underlayHolds(base(), 90, 60)).toBe(false);
  });
});

describe('координаты по чертежу', () => {
  const u = { image: '', width: 1000, height: 500, mPerPx: 0.1, cx: 12, cy: -7, rotation: 0, opacity: 0.5, visible: true };

  it('левый нижний угол чертежа — это его начало координат', () => {
    const origin = underlayOrigin(u);
    expect(fromDrawing(u, 0, 0).x).toBeCloseTo(origin[0], 6);
    expect(fromDrawing(u, 0, 0).y).toBeCloseTo(origin[1], 6);
  });

  it('внутри чертежа координаты лежат в его габаритах', () => {
    const b = { ...u, rotation: 30 };
    const size = { w: b.width * b.mPerPx, h: b.height * b.mPerPx };
    const corner = fromDrawing(b, 0, 0);
    const far = fromDrawing(b, size.w, size.h);
    const d0 = toDrawing(b, corner.x, corner.y);
    const d1 = toDrawing(b, far.x, far.y);
    expect(d0.x).toBeCloseTo(0, 6);
    expect(d0.y).toBeCloseTo(0, 6);
    expect(d1.x).toBeCloseTo(size.w, 6);
    expect(d1.y).toBeCloseTo(size.h, 6);
  });

  it('перевод туда и обратно не теряет точку', () => {
    for (const [x, y] of [[0, 0], [40, -20], [-55.5, 33.25]]) {
      const d = toDrawing(u, x!, y!);
      const back = fromDrawing(u, d.x, d.y);
      expect(back.x).toBeCloseTo(x!, 6);
      expect(back.y).toBeCloseTo(y!, 6);
    }
  });

  it('повёрнутый чертёж считает координаты вдоль своих сторон', () => {
    const turned = { ...u, rotation: 90 };
    const origin = underlayOrigin(turned);
    const corner = fromDrawing(turned, 0, 0);
    expect(corner.x).toBeCloseTo(origin[0], 6);
    expect(corner.y).toBeCloseTo(origin[1], 6);
    // Вдоль повёрнутого чертежа ширина идёт в другую сторону плана.
    const across = fromDrawing(turned, 100, 0);
    const along = fromDrawing(turned, 0, 50);
    expect(Math.hypot(across.x - corner.x, across.y - corner.y)).toBeCloseTo(100, 6);
    expect(Math.hypot(along.x - corner.x, along.y - corner.y)).toBeCloseTo(50, 6);
  });
});
