/**
 * «График значений» — the output DIALux draws as a forest of bars over the calculation grid.
 *
 * Every sample of the plane becomes a column as high as its illuminance: a hollow in the corner of
 * the pitch reads at a glance, where a table of numbers needs a search. The picture is drawn on a
 * canvas, so it prints with the report and needs no WebGL.
 */
import type { Grid } from '../model';
import { color, colorRGB, formatLux } from './colormap';

const COS30 = Math.cos(Math.PI / 6);
/** How flat the plane lies: an axonometric view has to keep the bars inside the sheet. */
const SQUASH = 0.3;
const SIN30 = SQUASH;

interface Spot {
  i: number;
  j: number;
  /** Value at the sample, lx. */
  v: number;
  /** Share of the scale, 0…1. */
  t: number;
}

export interface BarsOptions {
  width: number;
  height: number;
  /** Highest value of the scale, lx: the columns are cut at it, so the picture keeps its legend. */
  scaleMax: number;
  /** Paint the columns in shades of grey instead of false colours. */
  gray?: boolean;
}

/** Every sample of the grid, thinned out when the lattice is finer than the picture can show. */
function spots(values: ArrayLike<number>, nx: number, ny: number, scaleMax: number): { list: Spot[]; stride: number } {
  const total = nx * ny;
  const stride = Math.max(1, Math.ceil(Math.sqrt(total / 600)));
  const list: Spot[] = [];
  for (let j = 0; j < ny; j += stride) {
    for (let i = 0; i < nx; i += stride) {
      const v = values[j * nx + i] ?? 0;
      list.push({ i, j, v, t: Math.max(0, Math.min(1, v / (scaleMax || 1))) });
    }
  }
  // Far columns first: the near ones overlap them, as they would in a real axonometric view.
  return { list: list.sort((a, b) => a.i + a.j - (b.i + b.j)), stride };
}

/**
 * The grid as an axonometric picture: the plane lies flat, the bars stand on it.
 * Returns a canvas of the asked size; the caller puts it on a sheet or shows it on screen.
 */
export function barsCanvas(grid: Grid, values: ArrayLike<number>, options: BarsOptions): HTMLCanvasElement {
  const { width, height, scaleMax } = options;
  const ratio = 2.4;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);

  const { list } = spots(values, grid.nx, grid.ny, scaleMax);
  const stepU = grid.width / grid.nx;
  const stepV = grid.height / grid.ny;
  const padTop = 26;
  const padBottom = 34;
  const room = height - padTop - padBottom;

  // The plane fills the picture: fit both diagonal axes, then leave room for the tallest bar.
  // The depth of the axonometric view grows with the object, so the scale answers to both sides.
  const spanU = grid.width * COS30;
  const spanV = grid.height * COS30;
  const depth = (grid.width + grid.height) * SIN30;
  const baseHeight = room * 0.4;
  const s = Math.min(
    (width - 70) / Math.max(1, spanU + spanV),
    (room - baseHeight) / Math.max(1, depth),
  );
  const cx = width / 2;
  // The far corner is the highest point on the sheet: the picture is placed from it downwards.
  const cy = padTop + (depth * s) / 2 + baseHeight;
  const project = (u: number, v: number, t: number): [number, number] => [
    cx + (u - v) * COS30 * s,
    cy + (u + v) * SIN30 * s - t * baseHeight,
  ];

  const shade = (t: number, factor: number) => {
    const [r, g, b] = colorRGB(t);
    const k = (c: number) => Math.max(0, Math.min(255, Math.round(c * factor)));
    return `rgb(${k(r)},${k(g)},${k(b)})`;
  };

  // The base of the plane, so the picture shows where the columns stand.
  const half = [-grid.width / 2, -grid.height / 2];
  const base: [number, number][] = [
    [half[0], half[1]],
    [half[0] + grid.width, half[1]],
    [half[0] + grid.width, half[1] + grid.height],
    [half[0], half[1] + grid.height],
  ].map(([u, v]) => project(u, v, 0));
  ctx.beginPath();
  base.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(232,236,243,0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,104,130,0.75)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Faint lattice on the floor: without it the columns float.
  ctx.strokeStyle = 'rgba(120,136,168,0.28)';
  for (let i = 0; i <= grid.nx; i += Math.max(1, Math.round(grid.nx / 10))) {
    const u = half[0] + i * stepU;
    const [x0, y0] = project(u, half[1], 0);
    const [x1, y1] = project(u, half[1] + grid.height, 0);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  for (let j = 0; j <= grid.ny; j += Math.max(1, Math.round(grid.ny / 10))) {
    const v = half[1] + j * stepV;
    const [x0, y0] = project(half[0], v, 0);
    const [x1, y1] = project(half[0] + grid.width, v, 0);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  const r = Math.max(1.1, (Math.min(stepU, stepV) * s * COS30) / 2.6);
  for (const spot of list) {
    const u = half[0] + (spot.i + 0.5) * stepU;
    const v = half[1] + (spot.j + 0.5) * stepV;
    const [x, y] = project(u, v, 0);
    const top = project(u, v, spot.t);
    const h = y - top[1];
    const fill = options.gray ? shade(spot.t, 1) : color(spot.t);
    // Two side faces and a lid: enough to read a solid bar without a proper 3D engine.
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x, y + r * SIN30);
    ctx.lineTo(x, top[1] + r * SIN30);
    ctx.lineTo(x - r, top[1]);
    ctx.closePath();
    ctx.fillStyle = options.gray ? shade(spot.t, 0.78) : color(spot.t);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x, y + r * SIN30);
    ctx.lineTo(x, top[1] + r * SIN30);
    ctx.lineTo(x + r, top[1]);
    ctx.closePath();
    ctx.fillStyle = options.gray ? shade(spot.t, 0.62) : color(spot.t);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, top[1], r, r * SIN30, 0, 0, Math.PI * 2);
    ctx.fillStyle = options.gray ? shade(spot.t, 1.15) : fill;
    ctx.fill();
    if (h > 1.2) {
      ctx.strokeStyle = 'rgba(20,26,40,0.35)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
  }

  // Axes and a scale, so the heights mean something on paper. The labels sit under the two near
  // edges of the base, which are the lowest points of the picture, not on top of the bars.
  ctx.font = "11px 'Inter Variable', system-ui, sans-serif";
  ctx.fillStyle = 'rgba(40,50,70,0.85)';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const low = base.reduce((a, b) => (b[1] > a[1] ? b : a));
  const left = base.reduce((a, b) => (b[0] < a[0] ? b : a));
  const right = base.reduce((a, b) => (b[0] > a[0] ? b : a));
  const clampX = (x: number) => Math.min(width - 44, Math.max(44, x));
  ctx.fillText(`X, м — ${formatLux(grid.width)}`, clampX((low[0] + left[0]) / 2), low[1] + 17);
  ctx.fillText(`Y, м — ${formatLux(grid.height)}`, clampX((low[0] + right[0]) / 2), low[1] + 17);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(40,50,70,0.9)';
  ctx.font = "600 12px 'Inter Variable', system-ui, sans-serif";
  ctx.fillText(`лк · шкала 0 — ${formatLux(scaleMax)}`, 8, 14);

  return canvas;
}

/** The same picture as a data URL, for the sheets of the report. */
export function barsImage(grid: Grid, values: ArrayLike<number>, options: BarsOptions): string {
  return barsCanvas(grid, values, options).toDataURL('image/png');
}
