/**
 * Панель инструментов: какие разделы свойств показывать.
 *
 * Список разделов у проекта длинный, а нужны не все сразу: подложка — когда есть чертёж,
 * варианты — когда сравнивают установки. Поэтому разделы включаются и выключаются по
 * категориям, а сами настройки остаются в проекте: выключенный инструмент ничего не стирает,
 * он только убирает свой раздел из панели.
 */

export type ToolId = 'underlay' | 'spill' | 'stands' | 'fence' | 'masts' | 'types' | 'grid' | 'variants';

export interface Tool {
  id: ToolId;
  name: string;
  hint: string;
}

export interface ToolGroup {
  id: string;
  name: string;
  tools: Tool[];
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
  {
    id: 'field',
    name: 'Поле и участок',
    tools: [
      { id: 'underlay', name: 'Подложка', hint: 'чертёж участка под моделью' },
      { id: 'spill', name: 'Засветка', hint: 'предел за участком по CIE 150' },
    ],
  },
  {
    id: 'build',
    name: 'Конструкции',
    tools: [
      { id: 'stands', name: 'Трибуны', hint: 'ряды, высота, за воротами' },
      { id: 'fence', name: 'Ограда', hint: 'высота, стороны, глухой забор' },
    ],
  },
  {
    id: 'light',
    name: 'Опоры и свет',
    tools: [
      { id: 'masts', name: 'Мачты', hint: 'список опор и высоты' },
      { id: 'types', name: 'Прожекторы', hint: 'библиотека типов' },
      { id: 'grid', name: 'Сетка расчёта', hint: 'точки и плоскости Eв' },
    ],
  },
  { id: 'work', name: 'Работа', tools: [{ id: 'variants', name: 'Варианты', hint: 'снимки для сравнения' }] },
];

export type Tools = Record<ToolId, boolean>;

/** По умолчанию включено всё: панель выглядит как раньше, пока её не настроили. */
export const TOOLS_ALL_ON: Tools = {
  underlay: true,
  spill: true,
  stands: true,
  fence: true,
  masts: true,
  types: true,
  grid: true,
  variants: true,
};

export const TOOL_IDS = TOOL_GROUPS.flatMap((g) => g.tools.map((t) => t.id));

/** Сохранённый набор инструментов: неизвестное и битое отбрасываем, недостающее — включаем. */
export function toolsOf(saved: unknown): Tools {
  const out: Tools = { ...TOOLS_ALL_ON };
  if (!saved || typeof saved !== 'object') return out;
  for (const id of TOOL_IDS) {
    const value = (saved as Record<string, unknown>)[id];
    if (typeof value === 'boolean') out[id] = value;
  }
  return out;
}

/** Сколько инструментов выключено. */
export const toolsOff = (tools: Tools): number => TOOL_IDS.filter((id) => !tools[id]).length;

/** Все ли включены. */
export const toolsAll = (tools: Tools): boolean => toolsOff(tools) === 0;

/** Ничего не включено: панель оставляет только норму, советы и поле. */
export const TOOLS_ALL_OFF: Tools = TOOL_IDS.reduce((acc, id) => ({ ...acc, [id]: false }), {} as Tools);

/** Сколько инструментов категории включено — для подписи «2 из 3». */
export const groupOn = (tools: Tools, group: ToolGroup): number => group.tools.filter((tool) => tools[tool.id]).length;

/** Включить или выключить всю категорию разом: одним щелчком, а не по одному инструменту. */
export function setGroup(tools: Tools, group: ToolGroup, on: boolean): Tools {
  const next = { ...tools };
  for (const tool of group.tools) next[tool.id] = on;
  return next;
}
