import { describe, expect, it } from 'vitest';
import { createProject } from '../src/core/design';
import {
  calibratedScale,
  fitUnderlay,
  scaleAbout,
  underlayBounds,
  underlayCorners,
  underlayHolds,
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
