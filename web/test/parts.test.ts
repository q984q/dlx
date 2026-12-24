import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PARTS, PARTS, PART_GROUPS, printed, readParts, writeParts } from '../src/report/parts';

/** A store as small as the one the browser gives: enough for the choice of sheets. */
function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (n: number) => [...map.keys()][n] ?? null,
    get length() {
      return map.size;
    },
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), configurable: true });
});

describe('report contents', () => {
  it('offers the documents DIALux lists, and the summary cannot be turned off', () => {
    const ids = PARTS.map((p) => p.id);
    for (const id of ['summary', 'isolines', 'gray', 'color', 'bars', 'table', 'points']) {
      expect(ids).toContain(id);
    }
    // Every document sits in a group the window shows.
    expect(new Set(PARTS.map((p) => p.group))).toEqual(new Set(PART_GROUPS.map((g) => g.id)));
    expect(printed(new Set(), 'summary')).toBe(true);
    expect(printed(new Set(), 'bars')).toBe(false);
    expect(printed(new Set(['bars']), 'bars')).toBe(true);
  });

  it('starts from the sheets the report printed before the choice existed', () => {
    expect(readParts()).toEqual(new Set(DEFAULT_PARTS));
    // Six plan documents at once would be a wall of paper: the plan is a colour picture and a table.
    expect(DEFAULT_PARTS).toContain('color');
    expect(DEFAULT_PARTS).toContain('table');
    expect(DEFAULT_PARTS).not.toContain('bars');
  });

  it('remembers the choice and forgets nothing it cannot trust', () => {
    writeParts(new Set(['summary', 'bars', 'points']));
    expect(readParts()).toEqual(new Set(['summary', 'bars', 'points']));
    localStorage.setItem('svet-polya:report-parts', JSON.stringify(['summary', 'nonsense', 7]));
    expect(readParts()).toEqual(new Set(['summary']));
    localStorage.setItem('svet-polya:report-parts', 'не json');
    expect(readParts()).toEqual(new Set(DEFAULT_PARTS));
  });
});
