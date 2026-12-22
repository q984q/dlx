import { useCallback, useState } from 'react';

/**
 * Свёрнутые разделы панели свойств.
 *
 * Панель длинная: подложка, трибуны, сетка, мачты, прожекторы. На объекте нужны два-три раздела,
 * остальные только мешают прокрутке. Поэтому каждый раздел можно свернуть, а выбор помнится по
 * браузеру — как и панель инструментов, это привычка, а не данные проекта.
 */
const KEY = 'svetopole.collapsed';

const read = (): Record<string, boolean> => {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
};

const write = (map: Record<string, boolean>): void => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // Приватный режим: раздел всё равно свернётся, просто не запомнится.
  }
};

export function useCollapsed(id: string): { collapsed: boolean; toggle: () => void } {
  const [collapsed, setCollapsed] = useState(() => read()[id] === true);
  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      write({ ...read(), [id]: !prev });
      return !prev;
    });
  }, [id]);
  return { collapsed, toggle };
}
