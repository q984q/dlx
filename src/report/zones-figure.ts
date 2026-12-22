import type { Project } from '../core/project';
import type { ZoneMap } from '../core/zones';
import { NUMBERS } from '../plan/draw';

/**
 * Рисунок «зоны → прожекторы»: поле делится на девять зон, и в каждой видно, сколько
 * прожекторов какой мачты туда целится. По нему сразу понятно, кто держит углы,
 * кто центр и не осталась ли зона без света.
 */

/** Цвета мачт: их же повторяет подпись под рисунком. */
export const MAST_COLORS = ['#d64545', '#3f7fd0', '#2f8f57', '#b8790a', '#8a5bc0', '#0f8f8f', '#b4541c', '#5b6b7d'];

export function drawZoneFigure(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: Project,
  map: ZoneMap,
  theme: 'paper' | 'night' = 'paper',
): void {
  const paper = theme === 'paper';
  const ink = paper ? '#243027' : '#e8eef2';
  const muted = paper ? '#6d7b70' : '#9fb0bd';
  const turf = paper ? '#edf4e8' : '#16261c';
  const chalk = paper ? '#ffffff' : '#dfe9e2';
  const line = paper ? '#b9c9bd' : '#33475a';
  const padX = 46;
  const padY = 34;
  const boxW = width - padX * 2;
  const boxH = height - padY * 2;
  const k = Math.min(boxW / project.pitch.l, boxH / project.pitch.w);
  const w = project.pitch.l * k;
  const h = project.pitch.w * k;
  const x0 = (width - w) / 2;
  const y0 = (height - h) / 2;

  ctx.save();
  ctx.fillStyle = turf;
  ctx.fillRect(x0, y0, w, h);
  // Разметка поля по краю — это газон, а не чертёж: линии только по контуру и по зонам.
  ctx.strokeStyle = chalk;
  ctx.lineWidth = 2;
  ctx.strokeRect(x0, y0, w, h);

  const cellW = w / 3;
  const cellH = h / 3;
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 5]);
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(x0 + i * cellW, y0);
    ctx.lineTo(x0 + i * cellW, y0 + h);
    ctx.moveTo(x0, y0 + i * cellH);
    ctx.lineTo(x0 + w, y0 + i * cellH);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (const zone of map.zones) {
    // На экране строка 1 сверху, а в координатах поля — сверху по Y.
    const col = zone.col + 1;
    const row = 1 - zone.row;
    const left = x0 + col * cellW;
    const cellTop = y0 + row * cellH;
    const cx = left + cellW / 2;
    const cy = cellTop + cellH / 2;
    const nameH = 13;
    const gap = 6;
    const lineH = 18;
    const rows = Math.max(1, zone.shares.length);
    const blockH = nameH + gap + rows * lineH;
    const top = cy - blockH / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = muted;
    ctx.font = `600 11px ${NUMBERS}`;
    ctx.fillText(zone.name, cx, top + nameH / 2);
    if (zone.shares.length === 0) {
      ctx.fillStyle = muted;
      ctx.font = `600 12px ${NUMBERS}`;
      ctx.fillText('нет прожекторов', cx, top + nameH + gap + lineH / 2);
      continue;
    }
    // Строки «M1 · 4» с цветной точкой: у мачты свой цвет, он же в подписи.
    zone.shares.forEach((share, i) => {
      const index = project.masts.findIndex((m) => m.id === share.mastId);
      const color = MAST_COLORS[(index < 0 ? 0 : index) % MAST_COLORS.length]!;
      const name = project.masts[index]?.name ?? '—';
      const text = `${name} · ${share.count}`;
      ctx.font = `700 14px ${NUMBERS}`;
      const textW = ctx.measureText(text).width;
      const dotR = 3.8;
      const total = textW + dotR * 2 + 6;
      const leftEdge = cx - total / 2;
      const y = top + nameH + gap + lineH / 2 + i * lineH;
      ctx.beginPath();
      ctx.arc(leftEdge + dotR, y, dotR, 0, 7);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = paper ? '#1e2a22' : ink;
      ctx.textAlign = 'left';
      ctx.fillText(text, leftEdge + dotR * 2 + 6, y);
      ctx.textAlign = 'center';
    });
  }

  if (map.outside > 0) {
    ctx.fillStyle = muted;
    ctx.font = `600 11px ${NUMBERS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`мимо поля: ${map.outside}`, 4, height - 14);
  }
  ctx.restore();
}
