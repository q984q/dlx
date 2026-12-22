import { describe, expect, it } from 'vitest';
import { MAST_BAND, MIN_MAST_HEIGHT, minHeightAt, mastIssues } from '../src/core/rules';
import { createProject } from '../src/core/design';
import { FILES, load } from './files';

const base = () => {
  const lib = load(FILES.taraz);
  return createProject(
    {
      name: 't',
      l: 105,
      w: 68,
      layout: 'corners',
      offset: 10,
      height: 35,
      type: lib.types[0]!,
      perMast: 6,
      normId: 'en-1',
      maintenance: 0.8,
    },
    lib.types,
  );
};

describe('правила расстановки опор', () => {
  it('нужная высота — это расстояние до центра, умноженное на tg 25°', () => {
    expect(minHeightAt(40)).toBeCloseTo(18.65, 1);
    expect(minHeightAt(70)).toBeCloseTo(32.64, 1);
  });

  it('правильная установка проходит без замечаний', () => {
    expect(mastIssues(base())).toHaveLength(0);
  });

  it('опора в пятиметровой полосе — замечание', () => {
    const project = base();
    const mast = project.masts[0]!;
    const moved = {
      ...project,
      masts: project.masts.map((m) =>
        m.id === mast.id ? { ...m, x: project.pitch.cx + project.pitch.l / 2 + 2, y: project.pitch.cy + project.pitch.w / 2 + 2 } : m,
      ),
    };
    const issues = mastIssues(moved);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.problems.join(' ')).toMatch(new RegExp(`ближе ${MAST_BAND} м`));
  });

  it('низкая мачта получает и предупреждение о высоте, и расчёт нужной', () => {
    const project = { ...base(), masts: base().masts.map((m) => ({ ...m, h: 10 })) };
    const issues = mastIssues(project);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]!.problems.join(' ')).toMatch(new RegExp(`ниже ${MIN_MAST_HEIGHT} м`));
    expect(issues[0]!.problems.join(' ')).toMatch(/25°/);
    expect(issues[0]!.needHeight).toBeGreaterThan(MIN_MAST_HEIGHT);
  });
});
