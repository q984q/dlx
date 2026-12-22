import { describe, expect, it } from 'vitest';
import { zoneOf } from '../src/core/zones';

const pitch = { cx: 0, cy: 0, l: 100, w: 60 };

describe('куда светит прожектор', () => {
  it('центр и углы поля названы по-русски', () => {
    expect(zoneOf(pitch, 0, 0)).toBe('центр поля');
    expect(zoneOf(pitch, -50, -30)).toBe('левый нижний угол');
    expect(zoneOf(pitch, 50, 30)).toBe('правый верхний угол');
    expect(zoneOf(pitch, -50, 0)).toBe('левый край');
    expect(zoneOf(pitch, 0, 30)).toBe('верх, центр');
  });

  it('луч мимо поля виден отдельно', () => {
    expect(zoneOf(pitch, -80, 0)).toBe('мимо поля');
    expect(zoneOf(pitch, 0, 45)).toBe('мимо поля');
  });

  it('смещённое поле считается от своего центра', () => {
    const moved = { cx: 120, cy: -40, l: 100, w: 60 };
    expect(zoneOf(moved, 120, -40)).toBe('центр поля');
    expect(zoneOf(moved, 170, -70)).toBe('правый нижний угол');
  });
});
