/**
 * What the report prints, chosen the way DIALux asks: a list of documents with check boxes.
 *
 * DIALux offers its output as a tree — summary, isolines, grey scale, value graph, table, point
 * values — and so does this list. The choice belongs to the browser, not to the project: a client
 * wants the pictures, an installer wants the table, and the same project serves both.
 */

export type PartId =
  | 'summary'
  | 'isolines'
  | 'gray'
  | 'color'
  | 'bars'
  | 'table'
  | 'points'
  | 'vertical'
  | 'equipment'
  | 'aiming'
  | 'mounting'
  | 'power'
  | 'estimate'
  | 'act';

export type PartGroup = 'summary' | 'plan' | 'extra';

export interface PartDef {
  id: PartId;
  group: PartGroup;
  /** As the sheet is titled. */
  label: string;
  /** What the reader gets, in one line. */
  hint: string;
}

/** The groups, in the order the window lists them. */
export const PART_GROUPS: { id: PartGroup; title: string; note: string }[] = [
  { id: 'summary', title: 'Резюме', note: 'итог проверки по норме — без него отчёт не отчёт' },
  { id: 'plan', title: 'План (E)', note: 'по листу на каждую расчётную плоскость' },
  { id: 'extra', title: 'Дополнительно', note: 'ведомости, смета, протокол, вертикальная освещённость' },
];

export const PARTS: PartDef[] = [
  { id: 'summary', group: 'summary', label: 'Резюме', hint: 'норма, показатели и вывод «выполняется / нет»' },
  { id: 'isolines', group: 'plan', label: 'Изолинии (E)', hint: 'линии равной освещённости с подписями, лк' },
  { id: 'gray', group: 'plan', label: 'Градации серого (E)', hint: 'план в оттенках серого: так печатают на ч/б принтере' },
  { id: 'color', group: 'plan', label: 'Цветные градации (E)', hint: 'план в ложных цветах со шкалой, лк' },
  { id: 'bars', group: 'plan', label: 'График значений (E)', hint: 'столбики по точкам сетки: видно, где свет проваливается' },
  { id: 'table', group: 'plan', label: 'Таблица (E)', hint: 'освещённость в каждой точке сетки, лк' },
  { id: 'points', group: 'plan', label: 'Значения точек (E)', hint: 'список точек с координатами X, Y и значением' },
  { id: 'vertical', group: 'extra', label: 'Вертикальная освещённость', hint: 'четыре направления, для телекамеры' },
  { id: 'equipment', group: 'extra', label: 'Оборудование', hint: 'типы, количество, поток, мощность' },
  { id: 'aiming', group: 'extra', label: 'Прицеливание прожекторов', hint: 'куда и под каким углом смотрит каждый прибор' },
  { id: 'mounting', group: 'extra', label: 'Монтажная ведомость', hint: 'координаты, высоты и углы для монтажников' },
  { id: 'power', group: 'extra', label: 'Электрика', hint: 'линии, защита, заземление' },
  { id: 'estimate', group: 'extra', label: 'Смета', hint: 'оборудование и работы по ценам из окна' },
  { id: 'act', group: 'extra', label: 'Акт приёмки и протокол', hint: 'факт против расчёта, для замеров на объекте' },
];

/** What a fresh report prints: the same sheets as before the choice existed. */
export const DEFAULT_PARTS: PartId[] = [
  'summary',
  'color',
  'table',
  'vertical',
  'equipment',
  'aiming',
  'mounting',
  'power',
  'estimate',
  'act',
];

const STORAGE = 'svet-polya:report-parts';
const KNOWN = new Set<string>(PARTS.map((p) => p.id));

/** The choice as it was left, or the default one. Unknown ids are dropped, not trusted. */
export function readParts(): Set<PartId> {
  try {
    const raw = localStorage.getItem(STORAGE);
    if (!raw) return new Set(DEFAULT_PARTS);
    const saved = JSON.parse(raw) as unknown;
    if (!Array.isArray(saved)) return new Set(DEFAULT_PARTS);
    return new Set(saved.filter((id): id is PartId => typeof id === 'string' && KNOWN.has(id)));
  } catch {
    return new Set(DEFAULT_PARTS);
  }
}

export function writeParts(parts: Set<PartId>) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify([...parts]));
  } catch {
    // Private browsing keeps no memory: the choice lasts until the page is closed.
  }
}

/** True when a sheet of this kind is printed. The summary is the report itself, so it stays. */
export const printed = (parts: Set<PartId>, id: PartId) => id === 'summary' || parts.has(id);
