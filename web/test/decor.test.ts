import { describe, expect, it } from 'vitest';
import { TYPICAL } from '../src/design/library';
import { newProject } from '../src/project/edit';
import { addDecor, decorExtent, moveDecor, removeDecor } from '../src/project/decor';

const base = () => newProject(105, 68, [TYPICAL[0]]);

describe('ready-made models on the site', () => {
  it('puts a new model outside the far touchline, not on the pitch', () => {
    const { project, id } = addDecor(base(), { key: 'k1', name: 'covered-grandstand.glb' });
    expect(project.decor).toHaveLength(1);
    expect(project.decor![0]).toMatchObject({ id, key: 'k1', name: 'covered-grandstand.glb', angle: 0, scale: 1 });
    // The pitch is 68 m deep, so the model stands beyond its far side.
    expect(project.decor![0].y).toBeGreaterThan(34);
  });

  it('moves, turns and scales without touching the file key', () => {
    const first = addDecor(base(), { key: 'k1', name: 'grandstand.glb' }).project;
    const id = first.decor![0].id;
    const moved = moveDecor(first, id, { x: -62, y: 0, angle: 90, scale: 1.5 });
    expect(moved.decor![0]).toMatchObject({ key: 'k1', name: 'grandstand.glb', x: -62, y: 0, angle: 90, scale: 1.5 });
    expect(first.decor![0].x).not.toBe(-62); // the old project is untouched
  });

  it('removes a model and reports the extent of what is left', () => {
    const one = addDecor(base(), { key: 'a', name: 'a.glb' }).project;
    const two = addDecor(one, { key: 'b', name: 'b.glb' }, { x: 60, y: -40 }).project;
    expect(decorExtent(two)).toEqual({ minX: 0, minY: -40, maxX: 60, maxY: 46 });
    const left = removeDecor(two, two.decor![0].id);
    expect(left.decor).toHaveLength(1);
    expect(left.decor![0].key).toBe('b');
    expect(decorExtent(base())).toBeNull();
  });
});
