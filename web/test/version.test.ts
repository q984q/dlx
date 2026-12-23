import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILD, buildTitle, VERSION } from '../src/version';

describe('версия', () => {
  it('берётся из package.json и годится для экрана', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(VERSION).toBe(pkg.version);
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(buildTitle).toContain(VERSION);
  });

  it('время сборки в подсказке, когда оно есть', () => {
    if (BUILD) expect(buildTitle).toContain(BUILD);
    else expect(buildTitle).toBe(`версия ${VERSION}`);
  });
});
