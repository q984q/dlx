import { describe, expect, it } from 'vitest';
import { standardFor } from '../src/calc/standards';
import { demoProject } from '../src/project/demo';
import { newProject } from '../src/project/edit';
import { DEFAULT_ROOM, roomProject } from '../src/project/room';

const type = { id: 't', name: 'Прожектор', photometry: { c: [0], g: [0, 90], i: [[1000, 0]] }, flux: 10000, power: 100, lumArea: [0.4, 0.3] as [number, number], offset: 0.1, source: 'ies' as const };

describe('a project starts with a norm', () => {
  it('gives a new pitch the club class of EN 12193, not «не проверять»', () => {
    const project = newProject(105, 68, [type]);
    expect(project.standard).toBe('en2');
    expect(standardFor(project.standard)?.eh?.avg).toBe(200);
  });

  it('gives a new room an office norm with a glare limit', () => {
    const project = roomProject(DEFAULT_ROOM, [type]);
    expect(project.standard).toBe('in-office');
    const std = standardFor(project.standard);
    expect(std?.indoor).toBe(true);
    expect(std?.ugr).toBeGreaterThan(0);
  });
});

describe('the example on the start screen', () => {
  const demo = demoProject();

  it('is a floodlit pitch: four masts, twenty-four projectors each', () => {
    expect(demo.lums).toHaveLength(96);
  });

  it('carries its own name and a norm to check against', () => {
    expect(demo.name).toBe('Пример: стадион 105 × 68');
    expect(standardFor(demo.standard)?.eh?.avg).toBeGreaterThan(0);
  });

  it('is not the name of a new project, so its copy in the list is a separate entry', () => {
    expect(demo.name).not.toBe(newProject(105, 68, [type]).name);
  });
});
