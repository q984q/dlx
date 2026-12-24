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
 * Nine check points on the grid — the four corners, the centre and the middle of each side — plus the
 * darkest point the calculation knows. The points sit where the norm puts them: on the corner nodes
 * of a sports grid (EN 12193 §3.3) and in the centres of the rectangles in a room (EN 12464-1).
 * The darkest point is taken from the dense raster when it is known: the grid can step over a dark
 * strip, and an act that measures the wrong point proves nothing (audit, finding 1).
 */
export function controlPoints(
  grid: Grid,
  values: ArrayLike<number>,
  darkestOf?: { x: number; y: number; lux: number; where?: string },
): ControlPoint[] {
  const edges = (grid.metric ?? 'cells') === 'nodes';
  const at = (i: number, j: number) => {
    const u = edges
      ? (grid.nx > 1 ? -grid.width / 2 + (i * grid.width) / (grid.nx - 1) : 0)
      : -grid.width / 2 + ((i + 0.5) * grid.width) / grid.nx;
    const v = edges
      ? (grid.ny > 1 ? -grid.height / 2 + (j * grid.height) / (grid.ny - 1) : 0)
      : -grid.height / 2 + ((j + 0.5) * grid.height) / grid.ny;
    return [grid.center[0] + grid.ax[0] * u + grid.ay[0] * v, grid.center[1] + grid.ax[1] * u + grid.ay[1] * v] as [number, number];
  };
  const cells: [number, number, string][] = [
    [0, 0, edges ? 'левый дальний угол' : WORDS[0]],
    [grid.nx - 1, 0, edges ? 'правый дальний угол' : WORDS[1]],
    [Math.floor(grid.nx / 2), Math.floor(grid.ny / 2), WORDS[2]],
    [0, grid.ny - 1, edges ? 'левый ближний угол' : WORDS[3]],
    [grid.nx - 1, grid.ny - 1, edges ? 'правый ближний угол' : WORDS[4]],
    [Math.floor(grid.nx / 2), 0, WORDS[5]],
    [Math.floor(grid.nx / 2), grid.ny - 1, WORDS[6]],
    [0, Math.floor(grid.ny / 2), WORDS[7]],
    [grid.nx - 1, Math.floor(grid.ny / 2), WORDS[8]],
  ];
  const points: ControlPoint[] = cells.map(([i, j, where], k) => {
    const [x, y] = at(i, j);
    return { n: k + 1, where, x, y, lux: values[j * grid.nx + i] };
  });
  if (darkestOf) {
    points.push({ n: points.length + 1, where: darkestOf.where ?? 'самая тёмная точка растра', x: darkestOf.x, y: darkestOf.y, lux: darkestOf.lux });
    return points;
  }
  // Without a raster: the darkest node, the point a fitter is most likely to have got wrong.
  let darkest = 0;
  for (let k = 1; k < values.length; k++) if (values[k] < values[darkest]) darkest = k;
  const j = Math.floor(darkest / grid.nx);
  const i = darkest - j * grid.nx;
  const [x, y] = at(i, j);
  points.push({ n: points.length + 1, where: 'самая тёмная точка сетки', x, y, lux: values[darkest] });
  return points;
}

/** The darkest point of a raster, with its place on the plane. */
export function rasterDarkest(grid: Grid, nx: number, ny: number, values: ArrayLike<number>) {
  let darkest = 0;
  for (let k = 1; k < values.length; k++) if (values[k] < values[darkest]) darkest = k;
  const j = Math.floor(darkest / nx);
  const i = darkest - j * nx;
  // The raster is sampled on the edges of the rectangle, nodes included.
  const u = nx > 1 ? -grid.width / 2 + (i * grid.width) / (nx - 1) : 0;
  const v = ny > 1 ? -grid.height / 2 + (j * grid.height) / (ny - 1) : 0;
  return {
    x: grid.center[0] + grid.ax[0] * u + grid.ay[0] * v,
    y: grid.center[1] + grid.ax[1] * u + grid.ay[1] * v,
    lux: values[darkest],
    where: 'самая тёмная точка между узлами сетки',
  };
}

/** Figures the act compares: what the norm asks and what the calculation gives. */
export function protocolSummary(values: ArrayLike<number>, darkest?: number) {
  const s = stats(values);
  // Акт несёт и минимум сетки, и фактический минимум растра: вердикт считается по второму.
  const min = darkest !== undefined ? Math.min(s.min, darkest) : s.min;
  const u0 = s.avg ? min / s.avg : 0;
  const u1 = s.max ? min / s.max : 0;
  return [
    { label: 'Средняя освещённость Eср, лк', calc: formatLux(s.avg) },
    { label: 'Наименьшая Eмин по сетке, лк', calc: formatLux(s.min) },
    ...(darkest !== undefined ? [{ label: 'Наименьшая Eмин между узлами (растр 1 м), лк', calc: formatLux(Math.min(s.min, darkest)) }] : []),
    { label: 'Наибольшая Eмакс, лк', calc: formatLux(s.max) },
    { label: 'Неравномерность Eмин/Eср', calc: u0.toFixed(2).replace('.', ',') },
    { label: 'Неравномерность Eмин/Eмакс', calc: u1.toFixed(2).replace('.', ',') },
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
