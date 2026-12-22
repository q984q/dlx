/** Числа по-русски: запятая и тонкие пробелы между тысячами. */
export function num(v: number, digits = 0): string {
  return v.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Без лишних нулей: 12 вместо 12,0, но 12,5 остаётся. */
export const short = (v: number, digits = 2): string => v.toLocaleString('ru-RU', { maximumFractionDigits: digits });

const rules = new Intl.PluralRules('ru-RU');

/** plural(5, 'мачта', 'мачты', 'мачт') → «5 мачт». */
export function plural(n: number, one: string, few: string, many: string): string {
  const form = rules.select(n);
  return `${num(n)} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

export const lamps = (n: number): string => plural(n, 'прожектор', 'прожектора', 'прожекторов');
export const masts = (n: number): string => plural(n, 'мачта', 'мачты', 'мачт');

export const date = (t: number): string =>
  new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
