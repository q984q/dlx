import { describe, expect, it } from 'vitest';
import { TYPICAL } from '../src/design/library';
import { addMast, newProject } from '../src/project/edit';
import { MAX_LINK, projectFromLink, shareLink } from '../src/project/share';

describe('a project in a link', () => {
  it('comes back exactly as it went in', () => {
    const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
    const project = addMast(newProject(105, 68, [type]), -40, -24, 25, type, 4).project;
    const link = shareLink(project, 'https://example.test/');
    expect(link.url).toBeTruthy();
    expect(link.url!.startsWith('https://example.test/#p=')).toBe(true);
    const back = projectFromLink(new URL(link.url!).hash);
    expect(back).not.toBeNull();
    expect(back!.lums).toHaveLength(project.lums.length);
    expect(back!.lums[0].pos).toEqual(project.lums[0].pos);
    expect(back!.grids[0].nx).toBe(project.grids[0].nx);
    expect(back!.name).toBe(project.name);
    expect(link.length).toBeLessThan(MAX_LINK);
  });

  it('says no when the link would be too long, instead of making a broken one', () => {
    const type = TYPICAL.find((t) => t.id === 'led-200') ?? TYPICAL[0];
    const base = newProject(105, 68, [type]);
    // A drawing with a hundred thousand lines is a project no link can carry.
    const heavy = { ...base, underlay: Array.from({ length: 200_000 }, (_, k) => ((k * 2654435761) >>> 0) % 1000) };
    const link = shareLink(heavy, 'https://example.test/');
    expect(link.url).toBeNull();
    expect(link.reason).toContain('не принимают');
  });

  it('is not fooled by a broken address', () => {
    expect(projectFromLink('')).toBeNull();
    expect(projectFromLink('#p=not-a-project')).toBeNull();
    expect(projectFromLink('#other=1')).toBeNull();
  });
});
