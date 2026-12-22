import { describe, expect, it } from 'vitest';
import { groupOn, setGroup, TOOLS_ALL_OFF, TOOLS_ALL_ON, TOOL_GROUPS, TOOL_IDS, toolsAll, toolsOf, toolsOff } from '../src/core/tools';

describe('панель инструментов', () => {
  it('по умолчанию включено всё', () => {
    expect(toolsOf(null)).toEqual(TOOLS_ALL_ON);
    expect(toolsOff(TOOLS_ALL_ON)).toBe(0);
    expect(toolsAll(TOOLS_ALL_ON)).toBe(true);
  });

  it('сохранённый набор сливается с умолчаниями', () => {
    const tools = toolsOf({ stands: false, variants: false });
    expect(tools.stands).toBe(false);
    expect(tools.variants).toBe(false);
    // Остальное вернулось к умолчанию, а не выключилось.
    expect(tools.fence).toBe(true);
    expect(toolsOff(tools)).toBe(2);
    expect(toolsAll(tools)).toBe(false);
  });

  it('битое и чужое в сохранении не ломает панель', () => {
    expect(toolsOf('каша')).toEqual(TOOLS_ALL_ON);
    expect(toolsOf({ stands: 'нет', unknown: false })).toEqual(TOOLS_ALL_ON);
    expect(toolsOf(null)).toEqual(TOOLS_ALL_ON);
  });

  it('каждый инструмент лежит ровно в одной категории', () => {
    const seen = TOOL_GROUPS.flatMap((g) => g.tools.map((t) => t.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...TOOL_IDS].sort());
  });

  it('у каждого инструмента есть русское имя и подсказка', () => {
    for (const group of TOOL_GROUPS) {
      expect(group.name.length).toBeGreaterThan(3);
      for (const tool of group.tools) {
        expect(tool.name.length).toBeGreaterThan(3);
        expect(tool.hint.length).toBeGreaterThan(5);
      }
    }
  });

  it('категория включается и выключается целиком', () => {
    const build = TOOL_GROUPS.find((g) => g.id === 'build')!;
    const off = setGroup(TOOLS_ALL_ON, build, false);
    expect(off.stands).toBe(false);
    expect(off.fence).toBe(false);
    expect(off.masts).toBe(true);
    expect(toolsOff(off)).toBe(2);

    const mixed = setGroup({ ...off, masts: false }, build, true);
    expect(mixed.stands).toBe(true);
    expect(mixed.fence).toBe(true);
    // Чужие категории не тронуты.
    expect(mixed.masts).toBe(false);
  });

  it('счётчик категории показывает, сколько внутри включено', () => {
    const light = TOOL_GROUPS.find((g) => g.id === 'light')!;
    expect(groupOn(TOOLS_ALL_ON, light)).toBe(light.tools.length);
    expect(groupOn({ ...TOOLS_ALL_ON, grid: false }, light)).toBe(light.tools.length - 1);
  });

  it('«скрыть всё» оставляет панель без разделов, а «включить всё» возвращает', () => {
    expect(toolsOff(TOOLS_ALL_OFF)).toBe(TOOL_IDS.length);
    expect(toolsAll(TOOLS_ALL_OFF)).toBe(false);
    expect(toolsOf(TOOLS_ALL_OFF)).toEqual(TOOLS_ALL_OFF);
  });
});
