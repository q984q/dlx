import { describe, expect, test } from 'vitest';
import { PhotometryError, readPhotometry } from '../src/core/ies';
import { summarize, tableOf } from '../src/core/photometry';

/** Собирает файл IESNA:LM-63 типа C с одной плоскостью и заданными силами света, кд. */
function ies(candela: number[], extra: { horizontal?: number[]; watts?: number; lumens?: number } = {}): Uint8Array {
  const g = [0, 10, 20, 30, 40, 50, 60];
  const text = [
    'IESNA:LM-63-2002',
    '[TEST] svetopole',
    '[LUMINAIRE] TEST 400W',
    'TILT=NONE',
    `1 ${extra.lumens ?? 40000} 1 ${g.length} 1 1 1 0.4 0.3 0.1`,
    `1 1 ${extra.watts ?? 400}`,
    g.join(' '),
    '0',
    candela.map((cd) => cd.toFixed(1)).join(' '),
  ].join('\r\n');
  return new TextEncoder().encode(text);
}

describe('файлы фотометрии', () => {
  test('IES типа C читается как кривая силы света', () => {
    const cd = [8000, 7900, 7400, 5200, 1500, 300, 20];
    const p = readPhotometry(ies(cd), 'test.ies');
    expect(p.name).toBe('TEST 400W');
    expect(p.power).toBe(400);
    expect(p.flux).toBe(40000);
    expect(p.g).toEqual([0, 10, 20, 30, 40, 50, 60]);
    expect(p.source).toBe('test.ies');
    // Сила света хранится на килолюмен: 8000 кд при 40 000 лм — это 200 кд/клм.
    expect(p.intensity[0]).toBeCloseTo(200, 6);
    // Ширина луча по половине силы света: между 30° и 40° от оси, в полную ширину это 66°.
    expect(summarize(p).beam50[0]).toBeCloseTo(66.4, 1);
    expect(summarize(p).efficacy).toBeCloseTo(100, 6);
    const table = tableOf(p);
    expect(table.maxG).toBe(60);
    expect(table.data[0]).toBeCloseTo(200, 6);
  });

  test('поток берётся из файла, иначе считается по кривой', () => {
    const p = readPhotometry(ies([5000, 5000, 5000, 5000, 5000, 5000, 5000], { lumens: 0 }), 'flat.ies');
    expect(p.flux).toBeGreaterThan(0);
    expect(p.flux).toBeLessThan(40000 * 2);
  });

  test('битый файл объясняет, что не так', () => {
    expect(() => readPhotometry(new TextEncoder().encode('не тот файл'), 'x.ies')).toThrow(PhotometryError);
    const broken = new TextDecoder().decode(ies([1, 2, 3])).split('\r\n').slice(0, 6).join('\r\n');
    expect(() => readPhotometry(new TextEncoder().encode(broken), 'x.ies')).toThrow(/обрывается/);
  });

  test('EULUMDAT тоже читается', () => {
    // Раскладка EULUMDAT: имя, типоразмер, симметрия, число плоскостей C и γ, затем блоки строк.
    const ldt = [
      'SVETOPOLE',
      '0.4 0.3 0.1',
      '0', // симметрия: только плоскость C0
      '1', // плоскостей C
      '0',
      '7', // углов γ
      '0', // шаг между углами γ
      ...Array.from({ length: 18 }, () => '0'), // габариты, коэффициенты, пустые поля
      '1', // комплектов ламп
      '1', // ламп в комплекте
      '400',
      '40000', // поток, лм
      '0',
      '80', // индекс цветопередачи
      '400', // мощность, Вт
      ...Array.from({ length: 10 }, () => '0'),
      '0', // угол C
      ...'0 10 20 30 40 50 60'.split(' '), // углы γ, по одному в строке
      // В EULUMDAT сила света задана на 1000 лм, поэтому те же 200 кд/клм, что и в IES выше.
      ...'200 197.5 185 130 37.5 7.5 0.5'.split(' '),
    ].join('\r\n');
    const p = readPhotometry(new TextEncoder().encode(ldt), 'test.ldt');
    expect(p.power).toBe(400);
    expect(p.flux).toBe(40000);
    expect(p.intensity[0]).toBeCloseTo(200, 6);
  });
});
