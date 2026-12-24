/** Installation sheet for one mast: where on the pitch each of its numbered floodlights points. */
import { aimPoint } from '../calc/orientation';
import type { Area } from '../model';
import type { Mast } from '../project/edit';
import { drawMarkings } from './drawPlan';

const WIDTH = 440;
const HEIGHT = 300;
const RATIO = 3;

export function aimPlanImage(field: Area | undefined, mast: Mast, ground: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * RATIO;
  canvas.height = HEIGHT * RATIO;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(RATIO, RATIO);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const aims = mast.lums.map((l) => aimPoint(l.pos, l.rot, ground));
  const corners = field
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [
        field.center[0] + (field.ax[0] * i * field.width + field.ay[0] * j * field.height) / 2,
        field.center[1] + (field.ax[1] * i * field.width + field.ay[1] * j * field.height) / 2,
      ])
    : [];
  // Zoom to the mast and its aim points, keeping enough of the pitch around them to orient by.
  const points = [[mast.x, mast.y], ...aims.flatMap((a) => (a ? [[a[0], a[1]]] : []))];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const least = field ? Math.max(field.width, field.height) * 0.5 : 30;
  const scale = Math.min((WIDTH - 60) / Math.max(least, x1 - x0), (HEIGHT - 30) / Math.max(least * 0.6, y1 - y0));
  const screen = (x: number, y: number): [number, number] => [WIDTH / 2 + (x - (x0 + x1) / 2) * scale, HEIGHT / 2 - (y - (y0 + y1) / 2) * scale];

  if (field) {
    ctx.beginPath();
    corners.forEach(([x, y], k) => (k ? ctx.lineTo(...screen(x, y)) : ctx.moveTo(...screen(x, y))));
    ctx.closePath();
    ctx.fillStyle = '#eef6ef';
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = '#9fb3a6';
    ctx.lineWidth = 1;
    drawMarkings(ctx, field, screen);
  }

  const from = screen(mast.x, mast.y);
  ctx.strokeStyle = 'rgba(31,78,168,0.16)';
  ctx.lineWidth = 0.8;
  for (const a of aims) {
    if (!a) continue;
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...screen(a[0], a[1]));
    ctx.stroke();
  }

  // Floodlights aimed at (almost) the same spot share one tag.
  const groups: { x: number; y: number; numbers: number[] }[] = [];
  aims.forEach((a, k) => {
    if (!a) return;
    const [x, y] = screen(a[0], a[1]);
    const near = groups.find((g) => Math.hypot(g.x - x, g.y - y) < 13);
    if (near) near.numbers.push(k + 1);
    else groups.push({ x, y, numbers: [k + 1] });
  });
  ctx.font = "600 9.5px 'Inter Variable', system-ui, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  /** «3–17» for a run of numbers, plain digits for a short one, a count when it is too wide. */
  const label = (numbers: number[]) => {
    const sorted = [...numbers].sort((a, b) => a - b);
    if (sorted.length <= 3) return sorted.join(' ');
    const runs: string[] = [];
    for (let k = 0; k < sorted.length; ) {
      let last = k;
      while (last + 1 < sorted.length && sorted[last + 1] === sorted[last] + 1) last++;
      runs.push(last - k >= 2 ? `${sorted[k]}–${sorted[last]}` : sorted.slice(k, last + 1).join(' '));
      k = last + 1;
    }
    const text = runs.join(' ');
    return ctx.measureText(text).width > 96 ? `${sorted.length} шт.` : text;
  };
  const tag = (g: { x: number; y: number; numbers: number[] }) => {
    const width = Math.max(14.5, ctx.measureText(label(g.numbers)).width + 6);
    return { width, left: g.x - width / 2, right: g.x + width / 2, top: g.y - 7.25, bottom: g.y + 7.25 };
  };
  // Tags that would sit on top of each other are joined until none overlap.
  for (let guard = 0; guard < 60; guard++) {
    let merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      const a = tag(groups[i]);
      for (let j = i + 1; j < groups.length; j++) {
        const b = tag(groups[j]);
        if (a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2) {
          const [keep, drop] = groups[i].numbers.length >= groups[j].numbers.length ? [i, j] : [j, i];
          groups[keep].numbers.push(...groups[drop].numbers);
          groups.splice(drop, 1);
          merged = true;
          break;
        }
      }
    }
    if (!merged) break;
  }
  for (const g of groups) {
    const t = tag(g);
    ctx.beginPath();
    ctx.roundRect(t.left, t.top, t.width, 14.5, 7.25);
    ctx.fillStyle = '#1f4ea8';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(label(g.numbers), g.x, g.y + 0.5);
  }

  ctx.beginPath();
  ctx.arc(...from, 9, 0, 2 * Math.PI);
  ctx.fillStyle = '#f5b82e';
  ctx.fill();
  ctx.fillStyle = '#1f1500';
  ctx.font = "700 9px 'Inter Variable', system-ui, sans-serif";
  ctx.fillText(`М${mast.id + 1}`, from[0], from[1] + 0.5);
  return canvas.toDataURL('image/png');
}
