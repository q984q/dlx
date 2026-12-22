/**
 * Смета: what the installation is made of, how much of it there is, and what it costs at the prices
 * the user typed in. The quantities come from the project and from the electrical calculation, so a
 * mast added on the plan changes the cable, the breakers and the money on the next render.
 *
 * The unit prices are placeholders for the user's own quote — the sheet says so in plain words.
 * Nothing here guesses a supplier's price and pretends it is a fact.
 */
import type { Project } from '../model';
import { groundHeight, masts } from '../project/edit';
import type { PowerDesign } from './power';

export type PriceKey =
  | 'mast'
  | 'cable'
  | 'pipe'
  | 'trench'
  | 'breaker'
  | 'rcd'
  | 'spd'
  | 'rod'
  | 'box'
  | 'mount'
  | 'lum';

/** Reference unit prices, ₸, before VAT. Replace them with the supplier's quote. */
export const DEFAULT_PRICES: Record<PriceKey, number> = {
  mast: 62_000,
  cable: 1_450,
  pipe: 380,
  trench: 620,
  breaker: 7_800,
  rcd: 24_000,
  spd: 58_000,
  rod: 11_500,
  box: 5_600,
  mount: 14_000,
  lum: 118_000,
};

export interface EstimateItem {
  key: string;
  name: string;
  /** м, шт, компл. */
  unit: string;
  qty: number;
  price: number;
  /** Materials and installation are counted apart: the customer asks for both. */
  kind: 'material' | 'work' | 'other';
}

export interface Estimate {
  items: EstimateItem[];
  materials: number;
  works: number;
  /** Design and commissioning as a share of the rest, ₸. */
  design: number;
  commissioning: number;
  total: number;
  /** Total divided by the number of luminaires, ₸. */
  perLuminaire: number;
}

export interface EstimateOptions {
  /** Share of the design work, 0…1. */
  design?: number;
  /** Share of the commissioning, 0…1. */
  commissioning?: number;
}

export function estimate(project: Project, power: PowerDesign, prices: Partial<Record<PriceKey, number>> = {}, options: EstimateOptions = {}): Estimate {
  const price = (key: PriceKey) => prices[key] ?? DEFAULT_PRICES[key];
  const ground = groundHeight(project);
  const standing = masts(project);
  const items: EstimateItem[] = [];

  const byType = new Map<string, number>();
  for (const lum of project.lums) {
    const name = project.types.find((t) => t.id === lum.typeId)?.name ?? 'Светильник';
    byType.set(name, (byType.get(name) ?? 0) + 1);
  }
  for (const [name, count] of byType) {
    items.push({ key: `lum:${name}`, name: `Светильник «${name}»`, unit: 'шт', qty: count, price: price('lum'), kind: 'material' });
    items.push({ key: 'mount', name: 'Монтаж светильника на опоре или подвесе', unit: 'шт', qty: count, price: price('mount'), kind: 'work' });
  }

  if (standing.length) {
    const metres = standing.reduce((s, m) => s + Math.max(1, m.z - ground), 0);
    items.push({ key: 'mast', name: 'Мачта стальная с фундаментом и площадкой обслуживания', unit: 'м', qty: Math.round(metres * 10) / 10, price: price('mast'), kind: 'material' });
  }

  const cableLength = Math.round(power.circuits.reduce((s, c) => s + c.length, 0) + power.feeder.length);
  if (cableLength) {
    items.push({ key: 'cable', name: 'Кабель ВВГнг(А)-LS (сечения по листу электрики)', unit: 'м', qty: cableLength, price: price('cable'), kind: 'material' });
    items.push({ key: 'pipe', name: 'Труба ПНД / гофра для прокладки кабеля', unit: 'м', qty: Math.round(cableLength * 1.05), price: price('pipe'), kind: 'material' });
    items.push({ key: 'trench', name: 'Земляные работы: траншея 0,7 м с засыпкой', unit: 'м', qty: cableLength, price: price('trench'), kind: 'work' });
  }

  const breakers = power.circuits.length + 1;
  items.push({ key: 'breaker', name: 'Автоматический выключатель', unit: 'шт', qty: breakers, price: price('breaker'), kind: 'material' });
  items.push({ key: 'rcd', name: 'УЗО 30 мА на группы + селективное на вводе', unit: 'компл.', qty: 1, price: price('rcd'), kind: 'material' });
  items.push({ key: 'spd', name: 'УЗИП типа 2 на вводе', unit: 'компл.', qty: 1, price: price('spd'), kind: 'material' });
  if (power.earth) {
    items.push({ key: 'rod', name: 'Стержень заземления 3 м, Ø16 мм, с полосой', unit: 'шт', qty: power.earth.rods, price: price('rod'), kind: 'material' });
  }
  if (power.circuits.length) {
    items.push({ key: 'box', name: 'Клеммная коробка на опоре', unit: 'шт', qty: power.circuits.length, price: price('box'), kind: 'material' });
  }

  const materials = items.filter((i) => i.kind === 'material').reduce((s, i) => s + i.qty * i.price, 0);
  const works = items.filter((i) => i.kind === 'work').reduce((s, i) => s + i.qty * i.price, 0);
  const design = Math.round((materials + works) * (options.design ?? 0.1));
  const commissioning = Math.round((materials + works) * (options.commissioning ?? 0.05));
  const total = materials + works + design + commissioning;
  return { items, materials, works, design, commissioning, total, perLuminaire: project.lums.length ? total / project.lums.length : 0 };
}

/** The same sheet for Excel. */
export function estimateCsv(project: Project, data: Estimate, date = new Date()): string {
  const n = (v: number, d = 0) => v.toFixed(d).replace('.', ',');
  const lines = [
    `Смета;${project.name}`,
    `Дата;${date.toLocaleDateString('ru-RU')}`,
    '',
    'Наименование;Единица;Количество;Цена, ₸;Стоимость, ₸;Раздел',
    ...data.items.map((i) => `${i.name};${i.unit};${n(i.qty, 1)};${n(i.price)};${n(i.qty * i.price)};${i.kind === 'work' ? 'работы' : 'материалы'}`),
    '',
    `Материалы;₸;${n(data.materials)}`,
    `Работы;₸;${n(data.works)}`,
    `Проектирование;₸;${n(data.design)}`,
    `Пусконаладка;₸;${n(data.commissioning)}`,
    `Всего;₸;${n(data.total)}`,
    `На один светильник;₸;${n(data.perLuminaire)}`,
    '',
    'Цены — из сметы исполнителя, а не прайс поставщика: перед отправкой заказчику подставьте свои.',
  ];
  return lines.join('\r\n');
}
