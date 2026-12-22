/**
 * Акт приёмки и протокол «факт / расчёт». ГОСТ 24940-2016 asks for the illuminance to be measured at
 * check points and compared with the design; the document therefore prints the calculated value at
 * those points and leaves an empty column for the luxmeter reading. Nothing is filled in on the
 * customer's behalf: a measured number that was never measured is a lie in a signed document.
 */
import type { Grid, Project } from '../model';
import { formatLux } from '../render/colormap';
import { stats } from '../calc/illuminance';

export interface ControlPoint {
  /** 1-based number for the protocol. */
  n: number;
  /** Where it is, in words. */
  where: string;
  x: number;
  y: number;
  lux: number;
}

const WORDS = ['левый дальний', 'правый дальний', 'центр', 'левый ближний', 'правый ближний', 'середина дальней', 'середина ближней', 'середина левой', 'середина правой'];

/**
 * Nine check points on the grid — four corners one cell in, the centre and the middle of each side —
 * plus the darkest point of the grid. Enough to catch a lamp that is off or aimed wrong, few enough
 * to fit one sheet beside the signatures.
 */
export function controlPoints(grid: Grid, values: ArrayLike<number>): ControlPoint[] {
  const at = (i: number, j: number) => {
    const u = -grid.width / 2 + ((i + 0.5) * grid.width) / grid.nx;
    const v = -grid.height / 2 + ((j + 0.5) * grid.height) / grid.ny;
    return [grid.center[0] + grid.ax[0] * u + grid.ay[0] * v, grid.center[1] + grid.ax[1] * u + grid.ay[1] * v] as [number, number];
  };
  const cells: [number, number, string][] = [
    [0, 0, WORDS[0]],
    [grid.nx - 1, 0, WORDS[1]],
    [Math.floor(grid.nx / 2), Math.floor(grid.ny / 2), WORDS[2]],
    [0, grid.ny - 1, WORDS[3]],
    [grid.nx - 1, grid.ny - 1, WORDS[4]],
    [Math.floor(grid.nx / 2), 0, WORDS[5]],
    [Math.floor(grid.nx / 2), grid.ny - 1, WORDS[6]],
    [0, Math.floor(grid.ny / 2), WORDS[7]],
    [grid.nx - 1, Math.floor(grid.ny / 2), WORDS[8]],
  ];
  const points: ControlPoint[] = cells.map(([i, j, where], k) => {
    const [x, y] = at(i, j);
    return { n: k + 1, where, x, y, lux: values[j * grid.nx + i] };
  });
  // The darkest cell: the point a fitter is most likely to have got wrong.
  let darkest = 0;
  for (let k = 1; k < values.length; k++) if (values[k] < values[darkest]) darkest = k;
  const j = Math.floor(darkest / grid.nx);
  const i = darkest - j * grid.nx;
  const [x, y] = at(i, j);
  points.push({ n: points.length + 1, where: 'самая тёмная точка сетки', x, y, lux: values[darkest] });
  return points;
}

/** Figures the act compares: what the norm asks and what the calculation gives. */
export function protocolSummary(values: ArrayLike<number>) {
  const s = stats(values);
  return [
    { label: 'Средняя освещённость Eср, лк', calc: formatLux(s.avg) },
    { label: 'Наименьшая Eмин, лк', calc: formatLux(s.min) },
    { label: 'Наибольшая Eмакс, лк', calc: formatLux(s.max) },
    { label: 'Неравномерность Eмин/Eср', calc: s.u0.toFixed(2).replace('.', ',') },
    { label: 'Неравномерность Eмин/Eмакс', calc: s.u1.toFixed(2).replace('.', ',') },
  ];
}

/** The protocol as a file for the measurer: the calculated column is filled, the measured one waits. */
export function protocolCsv(project: Project, grid: Grid, values: ArrayLike<number>, date = new Date()): string {
  const n = (v: number) => v.toFixed(1).replace('.', ',');
  const lines = [
    `Протокол измерений;${project.name}`,
    `Площадка;${grid.name}`,
    `Дата;${date.toLocaleDateString('ru-RU')}`,
    `Коэффициент эксплуатации;${project.maintenance.toFixed(2).replace('.', ',')}`,
    '',
    '№;Где;X, м;Y, м;Расчёт, лк;Измерено, лк;Отклонение, %',
    ...controlPoints(grid, values).map((p) => `${p.n};${p.where};${n(p.x)};${n(p.y)};${n(p.lux)};;`),
    '',
    'Измерения выполняются аттестованным люксметром по ГОСТ 24940-2016, не раньше чем через 15 минут после включения.',
    'Колонку «Измерено» заполняет тот, кто мерил, и подписывает своей фамилией.',
  ];
  return lines.join('\r\n');
}
