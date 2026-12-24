import { describe, expect, it } from 'vitest';
import { llmf, lmf, lsf, rsmf, upkeep } from '../src/calc/upkeep';

describe('the maintenance factor', () => {
  it('falls as the hours add up and stops at 60 % of the flux', () => {
    expect(llmf(0, 50_000)).toBeCloseTo(1, 2);
    expect(llmf(10_000, 50_000)).toBeLessThan(llmf(1_000, 50_000));
    expect(llmf(200_000, 50_000)).toBeGreaterThanOrEqual(0.6);
  });

  it('loses more light where it is dirty and where nobody cleans', () => {
    expect(lmf('clean', 12)).toBeGreaterThan(lmf('normal', 12));
    expect(lmf('normal', 12)).toBeGreaterThan(lmf('dirty', 12));
    expect(lmf('normal', 24)).toBeLessThan(lmf('normal', 12));
    expect(lmf('dirty', 600)).toBeGreaterThanOrEqual(0.5);
  });

  it('keeps the surfaces out of doors and counts them inside', () => {
    expect(rsmf(false, 'normal')).toBe(1);
    expect(rsmf(true, 'normal')).toBeLessThan(1);
  });

  it('multiplies out to a factor a designer would recognise', () => {
    const outdoor = upkeep({ hoursPerYear: 1200, rated: 50_000, cleaning: 24, dirt: 'normal' });
    expect(outdoor.mf).toBeCloseTo(outdoor.llmf * outdoor.lsf * outdoor.lmf * outdoor.rsmf, 10);
    // Two years of burning, one cleaning: around 0,7–0,8, which is what outdoor designs use.
    expect(outdoor.mf).toBeGreaterThan(0.7);
    expect(outdoor.mf).toBeLessThan(0.85);
    expect(outdoor.note).toContain('Коэффициент эксплуатации');
    // A cleaner, better-kept installation scores higher.
    const tidy = upkeep({ hoursPerYear: 1200, rated: 100_000, cleaning: 6, dirt: 'clean' });
    expect(tidy.mf).toBeGreaterThan(outdoor.mf);
    expect(lsf(40_000, 50_000)).toBe(1);
    expect(lsf(49_000, 50_000)).toBeLessThan(1);
  });
});
