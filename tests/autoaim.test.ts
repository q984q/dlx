import { describe, expect, it } from 'vitest';
import { autoAim } from '../src/core/autoaim';
import { Solver } from '../src/core/lighting';
import { aimPolicy, check, NORMS, normOf } from '../src/core/norms';
import { activeGrid, type Project } from '../src/core/project';
import { FILES, load } from './files';

const norm = NORMS.find((n) => n.id === 'kff-4')!;

const aimed = (project: Project): Project => {
  let last = project;
  for (const step of autoAim(project, activeGrid(project), norm)) last = { ...project, luminaires: step.luminaires };
  return last;
};

const report = (project: Project) => {
  const results = new Solver().solve(project, activeGrid(project));
  const criteria = check(norm, results);
  return {
    results,
    failed: criteria.filter((c) => c.status === 'fail').length,
    checked: criteria.filter((c) => c.status !== 'info').length,
  };
};

describe('автонаведение по нормам', () => {
  const taraz = { ...load(FILES.taraz), normId: norm.id };

  it('не уводит среднюю ниже нормы и сокращает число нарушений', () => {
    const before = report(taraz);
    const after = report(aimed(taraz));
    expect(after.results.main.avg).toBeGreaterThanOrEqual(norm.eh.avg!);
    expect(after.failed).toBeLessThan(before.failed);
    expect(after.failed).toBeLessThanOrEqual(before.failed);
  });

  it('равномерность Eмин/Eср растёт, а не падает', () => {
    const before = report(taraz);
    const after = report(aimed(taraz));
    expect(after.results.main.u2).toBeGreaterThan(before.results.main.u2 + 0.05);
  });

  it('угол наклона луча не круче предела из политики, пока мачта достаёт до угла поля', () => {
    const project = aimed(taraz);
    const tilt = Math.tan((aimPolicy(norm).tilt * Math.PI) / 180);
    const { pitch } = project;
    for (const l of project.luminaires) {
      const mast = project.masts.find((m) => m.id === l.mastId)!;
      // Сколько нужно дотянуться, чтобы достать до самого дальнего угла поля.
      const dx = Math.max(Math.abs(mast.x - (pitch.cx - pitch.l / 2)), Math.abs(mast.x - (pitch.cx + pitch.l / 2)));
      const dy = Math.max(Math.abs(mast.y - (pitch.cy - pitch.w / 2)), Math.abs(mast.y - (pitch.cy + pitch.w / 2)));
      const need = Math.hypot(dx, dy);
      const distance = Math.hypot(l.aim[0] - mast.x, l.aim[1] - mast.y);
      // Полметра запаса на округление точки прицеливания.
      expect(distance).toBeLessThanOrEqual(Math.max(mast.h * tilt, need) + 0.5);
    }
  });

  it('наведение повторяемо: тот же проект даёт те же точки', () => {
    const first = aimed(taraz);
    const second = aimed(taraz);
    first.luminaires.forEach((l, i) => expect(l.aim).toEqual(second.luminaires[i]!.aim));
  });

  it('из плохого старта — все прожекторы в центр — выходит рабочая картина', () => {
    const bad = {
      ...taraz,
      luminaires: taraz.luminaires.map((l) => ({ ...l, aim: [taraz.pitch.cx, taraz.pitch.cy, 0] as [number, number, number] })),
    };
    const start = report(bad);
    const after = report(aimed(bad));
    expect(after.results.main.u2).toBeGreaterThan(start.results.main.u2 + 0.2);
    expect(after.results.main.avg).toBeGreaterThan(norm.eh.avg! * 0.9);
    expect(after.failed).toBeLessThanOrEqual(start.failed);
  });

  it('вертикальные плоскости учитываются только у норм, где они есть', () => {
    expect(normOf({ ...taraz, normId: 'kff-4' }).ev).toBeDefined();
    expect(normOf({ ...taraz, normId: 'en-3' }).ev).toBeUndefined();
    expect(aimPolicy(normOf({ ...taraz, normId: 'en-3' })).ev).toBe(0);
  });
});
