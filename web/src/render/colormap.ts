const STOPS: [number, [number, number, number]][] = [
  [0, [10, 10, 30]],
  [0.12, [34, 30, 130]],
  [0.28, [30, 92, 214]],
  [0.42, [16, 168, 180]],
  [0.56, [36, 185, 80]],
  [0.7, [224, 220, 44]],
  [0.82, [240, 138, 36]],
  [0.92, [222, 48, 30]],
  [1, [255, 236, 236]],
];

const LUT = Array.from({ length: 256 }, (_, k) => {
  const t = k / 255;
  const hi = STOPS.findIndex(([s]) => s >= t);
  if (hi <= 0) return STOPS[0][1];
  const [a, ca] = STOPS[hi - 1];
  const [b, cb] = STOPS[hi];
  return ca.map((v, c) => Math.round(v + ((cb[c] - v) * (t - a)) / (b - a))) as [number, number, number];
});

export const colorRGB = (t: number) => LUT[Math.max(0, Math.min(255, Math.round(t * 255)))];

/** CSS colour of one shade of the grey scale. */
export const grayLevel = (t: number) => `rgb(${grayRGB(t).join(',')})`;

/** The same scale in shades of grey: dark where the light is weak, white where it is strong. */
export const grayRGB = (t: number): [number, number, number] => {
  const v = Math.round(30 + 225 * Math.max(0, Math.min(1, t)));
  return [v, v, v];
};
export const color = (t: number) => `rgb(${colorRGB(t).join(',')})`;

const SCALES = [20, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000];
export const niceScale = (max: number) => SCALES.find((s) => s >= max) ?? Math.ceil(max / 5000) * 5000;

const LEVELS = [1, 2, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000];
export function isoLevels(max: number): number[] {
  const usable = LEVELS.filter((l) => l < max && l >= max / 25);
  return usable.slice(-8);
}

/** Paints row-major values (row 0 = smallest y) into a canvas of the same size. */
export function heatCanvas(values: ArrayLike<number>, nx: number, ny: number, scaleMax: number, gray = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = nx;
  canvas.height = ny;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(nx, ny);
  for (let k = 0; k < nx * ny; k++) {
    const [r, g, b] = (gray ? grayRGB : colorRGB)(values[k] / scaleMax);
    image.data.set([r, g, b, 255], 4 * k);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Fixed decimals with the Russian decimal comma. */
export const fmt = (v: number, digits = 0) => v.toFixed(digits).replace('.', ',');
export const formatLux = (v: number) => fmt(v, v >= 100 ? 0 : v >= 10 ? 1 : 2);
/** Up to one decimal, with the Russian decimal comma. */
export const short = (v: number) => String(Math.round(v * 10) / 10 || 0).replace('.', ',');
/** plural(4, 'мачта', 'мачты', 'мачт') → 'мачты'. */
export const plural = (n: number, one: string, few: string, many: string) =>
  n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
/** A coordinate in metres to one decimal, without "-0,0". */
export const coord = (v: number) => fmt(Math.round(v * 10) / 10 || 0, 1);
