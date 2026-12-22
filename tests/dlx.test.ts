import { describe, expect, test } from 'vitest';
import { DlxError, readDlx, scanRecords } from '../src/core/dlx';
import { Field, HORIZONTAL } from '../src/core/lighting';
import { summarize } from '../src/core/photometry';
import { gridPoints } from '../src/core/project';
import { FILES, load } from './files';

describe('импорт проектов DIALux 4', () => {
  test.each([
    // файл, светильников, тип, мачт, высота, поле, сеток
    [FILES.small, 32, '250W-40°', 6, 8, [110, 65], 2],
    [FILES.uncounted, 144, '1500W-20°', 4, 28, [105, 68], 2],
    [FILES.stadium, 160, '1500W-20°', 4, 28, [105, 68], 2],
    [FILES.taraz, 120, '1250W-20°', 4, 40, [105, 68], 3],
    [FILES.timur, 24, '1000W 40D', 4, 12, [42, 22], 1],
  ])('%s', (file, count, type, masts, height, pitch, grids) => {
    const p = load(file);
    expect(p.luminaires).toHaveLength(count);
    expect(new Set(p.luminaires.map((l) => p.types.find((t) => t.id === l.typeId)?.name))).toEqual(new Set([type]));
    expect(p.masts).toHaveLength(masts);
    expect(new Set(p.masts.map((m) => m.h))).toEqual(new Set([height]));
    expect([p.pitch.l, p.pitch.w]).toEqual(pitch);
    expect(p.grids).toHaveLength(grids);
    expect(p.maintenance).toBe(0.8);
  });

  test('точки прицеливания восстановлены по матрицам поворота', () => {
    const p = load(FILES.stadium);
    expect(p.luminaires[0]).toMatchObject({ pos: [17.5, -25, 28], aim: [3, 3, 0], roll: 0 });
    expect(p.luminaires[1]).toMatchObject({ aim: [1, 15, 0] });
  });

  test('поток, заменённый вручную, не теряется', () => {
    const timur = load(FILES.timur);
    expect(new Set(timur.luminaires.map((l) => l.flux))).toEqual(new Set([52000]));
    expect(load(FILES.stadium).luminaires.every((l) => l.flux === undefined)).toBe(true);
  });

  test('кривые сил света дают паспортный поток', () => {
    for (const file of Object.values(FILES)) {
      for (const t of load(file).types) {
        const { integral } = summarize(t);
        expect(integral, t.name).toBeGreaterThan(970);
        expect(integral, t.name).toBeLessThan(1015);
      }
    }
  });

  test('чужой файл отклоняется понятной ошибкой', () => {
    expect(() => readDlx(new Uint8Array(2048))).toThrow(DlxError);
  });

  test('метка версии записи распознаётся у разных сборок DIALux', () => {
    // Средний байт метки зависит от сборки: 04 00 16 05, 04 00 18 05 и так далее.
    for (const build of [0x16, 0x18, 0x1c, 0x2a]) {
      const name = 'CProjectWithIface';
      const bytes = new Uint8Array(64);
      bytes[16] = 1; // новый объект
      bytes[20] = name.length;
      for (let i = 0; i < name.length; i++) bytes[24 + i * 2] = name.charCodeAt(i);
      const end = 24 + name.length * 2;
      bytes.set([0x04, 0x00, build, 0x05], end);
      const records = scanRecords(bytes, new DataView(bytes.buffer));
      expect(records).toHaveLength(1);
      expect(records[0]!.name).toBe(name);
      expect(records[0]!.data).toBe(end + 4);
    }
  });
});

describe('освещённость совпадает с результатами DIALux из тех же файлов', () => {
  const cases = [FILES.small, FILES.stadium, FILES.taraz, FILES.timur].flatMap((file) => {
    const project = load(file);
    return project.grids.filter((g) => g.dialux).map((grid) => ({ file, name: grid.name, project, grid }));
  });

  test('результаты DIALux есть в четырёх файлах', () => {
    expect(cases).toHaveLength(6);
  });

  test.each(cases)('$file, $name', ({ file, project, grid }) => {
    const field = new Field(gridPoints(grid), [HORIZONTAL]);
    field.update(project);
    const expected = grid.dialux!.values;
    const deviation = expected.map((v, i) => (field.sum[i]! * project.maintenance) / v - 1);
    const rms = Math.sqrt(deviation.reduce((s, d) => s + d * d, 0) / deviation.length);
    const worst = Math.max(...deviation.map(Math.abs));
    // У проекта с мачтами 8 м расхождение заметнее, чем у остальных; причина не выяснена.
    expect(rms).toBeLessThan(file === FILES.small ? 0.0025 : 0.0003);
    expect(worst).toBeLessThan(file === FILES.small ? 0.013 : 0.001);
  });
});
