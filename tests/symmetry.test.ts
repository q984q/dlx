import { describe, expect, test } from 'vitest';
import { createProject, mastSpots, suggestHeight, LAYOUTS } from '../src/core/design';
import { isMirrored, mastTwins, withTwins } from '../src/core/symmetry';
import library from '../src/library/luminaires.json';
import type { Photometry } from '../src/core/photometry';
import { FILES, load } from './files';

const LIBRARY = library as unknown as Photometry[];

describe('зеркальные мачты и прожекторы', () => {
  test('проект из DIALux с зеркальной расстановкой связывается', () => {
    const p = load(FILES.taraz);
    expect(p.symmetric).toBe(true);
    expect(isMirrored(p)).toBe(true);
    const first = p.luminaires[0]!;
    expect(withTwins(p, [first.id])).toHaveLength(4);
    expect(mastTwins(p, p.masts[0]!)).toHaveLength(3);
  });

  test('сдвинутый прицел выпадает из зеркальной группы', () => {
    const p = load(FILES.taraz);
    const first = p.luminaires[0]!;
    const broken = { ...p, luminaires: p.luminaires.map((l) => (l.id === first.id ? { ...l, aim: [l.aim[0] + 3, l.aim[1], l.aim[2]] as const } : l)) };
    expect(withTwins(broken, [first.id])).toHaveLength(1);
  });

  test('новый проект собирается зеркальным', () => {
    const p = createProject({ name: 'Тест', l: 60, w: 40, layout: 'sides4', offset: 5, height: 15, type: LIBRARY[0]!, perMast: 4, normId: 'en-1', maintenance: 0.8 }, []);
    expect(p.symmetric).toBe(true);
    expect(isMirrored(p)).toBe(true);
    expect(p.luminaires).toHaveLength(16);
    expect(isMirrored(p)).toBe(true);
    const twins = withTwins(p, [p.luminaires[0]!.id]);
    expect(twins).toHaveLength(4);
  });

  test('раскладки мачт стоят вне поля', () => {
    for (const layout of LAYOUTS) {
      const spots = mastSpots(layout.id, 105, 68, 12);
      expect(spots).toHaveLength(layout.masts);
      for (const [x, y] of spots) {
        expect(Math.abs(x) > 52.5 || Math.abs(y) > 34).toBe(true);
      }
      expect(suggestHeight(layout.id, 105, 68, 12)).toBeGreaterThan(10);
    }
  });
});
