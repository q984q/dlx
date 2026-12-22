import { gridPoints } from '../calc/illuminance';
import type { Grid } from '../model';
import { colorRGB, fmt, short } from '../render/colormap';

interface Props {
  grid: Grid;
  values: ArrayLike<number>;
  scaleMax: number;
  /** DIALux's saved values, to show the difference instead. */
  reference?: number[];
  plain?: boolean;
}

/** Grid values laid out like the plan: largest Y on top. */
export function ValuesTable({ grid, values, scaleMax, reference, plain }: Props) {
  const points = gridPoints(grid, grid.nx, grid.ny);
  const rows = Array.from({ length: grid.ny }, (_, k) => grid.ny - 1 - k);
  const cols = Array.from({ length: grid.nx }, (_, i) => i);
  return (
    <table className="values">
      <thead>
        <tr>
          <th>Y \ X</th>
          {cols.map((i) => (
            <th key={i}>{short(points[3 * i])}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((j) => (
          <tr key={j}>
            <th>{short(points[3 * j * grid.nx + 1])}</th>
            {cols.map((i) => {
              const k = j * grid.nx + i;
              if (reference) {
                const diff = values[k] - reference[k];
                const text = Math.abs(diff) < 0.05 ? '0' : (diff > 0 ? '+' : '') + fmt(diff, Math.abs(diff) < 10 ? 1 : 0);
                return <td key={i}>{text}</td>;
              }
              const [r, g, b] = colorRGB(values[k] / scaleMax);
              return (
                <td key={i} style={plain ? undefined : { background: `rgba(${r},${g},${b},0.45)` }}>
                  {fmt(values[k], values[k] >= 10 ? 0 : 1)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
