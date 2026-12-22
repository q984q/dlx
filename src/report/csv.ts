import { aimAngles } from '../core/angles';
import { gridPoint, luminaireFlux, typeOf, type Project } from '../core/project';
import { zoneOf } from '../core/zones';
import type { Outcome } from '../state/store';

/** CSV для русской версии Excel: точка с запятой, запятая в числах, BOM в начале. */
function csv(rows: (string | number)[][]): Blob {
  const cell = (v: string | number) => {
    if (typeof v === 'number') return String(Math.round(v * 1000) / 1000).replace('.', ',');
    return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return new Blob(['\ufeff', rows.map((r) => r.map(cell).join(';')).join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
}

/** Таблица наведения: по ней прожекторы выставляют на мачте. */
export function aimingCsv(p: Project): Blob {
  const rows: (string | number)[][] = [
    ['Мачта', 'Прожектор', 'Тип', 'Мощность, Вт', 'Поток, лм', 'Крепление X, м', 'Крепление Y, м', 'Высота, м', 'Точка X, м', 'Точка Y, м', 'Точка Z, м', 'От вертикали, °', 'Азимут от оси X, °', 'Поворот корпуса, °', 'Куда светит'],
  ];
  for (const m of p.masts) {
    p.luminaires
      .filter((l) => l.mastId === m.id)
      .forEach((l, i) => {
        const t = typeOf(p, l);
        const a = aimAngles(l);
        rows.push([
          m.name,
          i + 1,
          t?.name ?? '',
          t?.power ?? 0,
          luminaireFlux(l, t),
          ...l.pos,
          ...l.aim,
          a.tilt,
          a.azimuth,
          l.roll,
          zoneOf(p.pitch, l.aim[0], l.aim[1]),
        ]);
      });
  }
  return csv(rows);
}

/** Освещённость в точках сетки: ряды сверху вниз, как на плане. */
export function valuesCsv({ shown: grid, shownValues }: Outcome): Blob {
  const rows: (string | number)[][] = [['Y, м \\ X, м', ...Array.from({ length: grid.nx }, (_, i) => gridPoint(grid, i, 0)[0])]];
  for (let j = grid.ny - 1; j >= 0; j--) {
    rows.push([gridPoint(grid, 0, j)[1], ...Array.from(shownValues.subarray(j * grid.nx, (j + 1) * grid.nx))]);
  }
  return csv(rows);
}
