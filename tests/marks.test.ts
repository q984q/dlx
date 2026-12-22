import { describe, expect, it } from 'vitest';
import { pitchKit, pitchMarks } from '../src/plan/pitch-marks';

describe('разметка по видам', () => {
  it('футбол остался футболом: ворота 7,32 м и штрафная', () => {
    const marks = pitchMarks(105, 68, 'football');
    expect(marks.goal.width).toBeCloseTo(7.32, 2);
    expect(marks.stripes).toBeGreaterThan(10);
    expect(marks.net).toBeUndefined();
    expect(marks.hoops).toBeUndefined();
    // Штрафная: две линии на 16,5 м от лицевых.
    const boxLines = marks.lines.filter((line) => line.some(([x]) => Math.abs(Math.abs(x) - 36) < 0.01));
    expect(boxLines.length).toBeGreaterThanOrEqual(2);
  });

  it('баскетбол: кольца на 3,05 м, трёхочковая и штрафная', () => {
    const marks = pitchMarks(28, 15, 'basketball');
    expect(marks.hoops).toHaveLength(2);
    const hoop = marks.hoops![0]!;
    expect(hoop.rim).toBeCloseTo(3.05, 2);
    expect(Math.abs(hoop.x)).toBeCloseTo(14 - 1.575, 3);
    expect(hoop.boardWidth).toBeCloseTo(1.8, 2);
    // Трёхочковая дуга 6,75 м вокруг кольца.
    const arc = marks.arcs.find((a) => Math.abs(a.r - 6.75) < 0.01)!;
    expect(arc).toBeDefined();
    expect(Math.abs(Math.abs(arc.x) - (14 - 1.575))).toBeCloseTo(0, 3);
    // Штрафная 4,9 м в ширину и 5,8 м в глубину: линия штрафного броска.
    const free = marks.lines.some((line) => line.every(([x]) => Math.abs(Math.abs(x) - (14 - 5.8)) < 0.01));
    expect(free).toBe(true);
    // Полукруг штрафной — пунктиром.
    expect(marks.dashed.length).toBeGreaterThan(0);
    expect(marks.goal.width).toBe(0);
    expect(marks.stripes).toBe(0);
  });

  it('волейбол: линия нападения в 3 м и сетка 2,43 м', () => {
    const marks = pitchMarks(18, 9, 'volleyball');
    expect(marks.net).toMatchObject({ height: 2.43, centre: 2.43 });
    const attack = marks.lines.filter((line) => line.every(([x]) => Math.abs(Math.abs(x) - 3) < 0.01));
    expect(attack).toHaveLength(2);
  });

  it('теннис: одиночные линии 8,23 и подача в 6,4 м от сетки', () => {
    const marks = pitchMarks(23.77, 10.97, 'tennis');
    expect(marks.net?.height).toBeCloseTo(1.07, 2);
    expect(marks.net?.centre).toBeCloseTo(0.914, 3);
    // Одиночная линия идёт вдоль корта, линия подачи — поперёк: их и различаем.
    const singles = marks.lines.filter((line) => line.length === 2 && line[0]![1] === line[1]![1] && Math.abs(Math.abs(line[0]![1]) - 4.115) < 0.01);
    expect(singles).toHaveLength(2);
    const service = marks.lines.filter((line) => line.length === 2 && line[0]![0] === line[1]![0] && Math.abs(Math.abs(line[0]![0]) - 6.4) < 0.01);
    expect(service).toHaveLength(2);
  });

  it('гандбол: площадь 6 м, свободные 9 м пунктиром, ворота 3 м', () => {
    const marks = pitchMarks(40, 20, 'handball');
    expect(marks.goal.width).toBeCloseTo(3, 2);
    expect(marks.arcs.some((a) => Math.abs(a.r - 6) < 0.01)).toBe(true);
    expect(marks.dashed.length).toBeGreaterThan(1);
    // Дуга 9 м не выходит за боковую линию.
    for (const line of marks.dashed) {
      for (const [, y] of line) expect(Math.abs(y)).toBeLessThanOrEqual(10.001);
    }
    // 7-метровая отметка.
    expect(marks.spots.some(([x]) => Math.abs(Math.abs(x) - 13) < 0.01)).toBe(true);
  });

  it('снаряды описаны словами для отчёта', () => {
    expect(pitchKit(pitchMarks(28, 15, 'basketball'), 'basketball')).toContain('кольца на 3,05 м');
    expect(pitchKit(pitchMarks(18, 9, 'volleyball'), 'volleyball')).toBe('сетка 2,43 м, линия нападения 3 м');
    expect(pitchKit(pitchMarks(23.77, 10.97, 'tennis'), 'tennis')).toContain('0,914 м по центру');
    expect(pitchKit(pitchMarks(40, 20, 'handball'), 'handball')).toContain('площадь вратаря 6 м');
    expect(pitchKit(pitchMarks(105, 68, 'football'), 'football')).toContain('ворота 7,32 × 2,44 м');
    // У футзала ворота тоже 3 м, но разметка другая — текст не должен съезжать на гандбол.
    expect(pitchKit(pitchMarks(40, 20, 'futsal'), 'futsal')).toContain('штрафная из четвертей 6 м');
  });

  it('незнакомый вид получает площадку без чужой разметки', () => {
    const marks = pitchMarks(30, 20, 'кёрлинг');
    expect(marks.goal.width).toBe(0);
    expect(marks.net).toBeUndefined();
    expect(marks.hoops).toBeUndefined();
    expect(marks.stripes).toBe(0);
    expect(marks.lines).toHaveLength(2);
  });
});
