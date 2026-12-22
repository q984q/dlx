import type { Loop } from '../core/contour';
import { intensityAt, tableOf } from '../core/photometry';
import { gridPoint, luminaireFlux, typeOf, type Luminaire, type Project } from '../core/project';
import { MAST_BAND } from '../core/rules';
import { fenceOf, fenceSpans } from '../core/fence';
import { standBands } from '../core/stands';
import { hallOf } from '../core/hall';
import { underlayBounds, underlayCorners, type Underlay } from '../core/underlay';
import { DEG, frameFromAim } from '../core/vec';
import type { Layers, Outcome } from '../state/store';
import type { MapField } from './map-field';
import { bandColors, css, isLight, THEMES, type Theme, type ThemeName } from './palette';
import { imageFor } from './underlay-image';
import { pitchMarks } from './pitch-marks';
import { sportOf } from '../core/sports';

export interface Camera {
  /** Точка мира в центре холста, м. */
  x: number;
  y: number;
  /** Пикселей на метр. */
  scale: number;
}

export interface PlanStyle {
  theme: ThemeName;
  layers: Layers;
  /** Выделенные прожекторы. */
  picked: ReadonlySet<string>;
  /** Прожекторы, которые изменятся вместе с выделенными. */
  linked: ReadonlySet<string>;
  mastId: string | null;
  hover: { kind: 'lamp' | 'mast'; id: string } | null;
  /** Кегль подписей, px. */
  text: number;
  /** false — миниатюра без подписей. */
  labels: boolean;
  /** Показать полосу 5 м вокруг поля, где опоры ставить нельзя. */
  zone?: boolean;
  /** Точки калибровки подложки, м: две отметки и линия между ними. */
  calib?: [number, number][];
}

export const NUMBERS = "'Sofia Sans Extra Condensed Variable', 'Arial Narrow', sans-serif";

export const lux = (v: number, digits = v >= 100 ? 0 : 1): string =>
  v.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });

/**
 * Габарит всего, что рисуется на плане: территория, мачты, трибуны, ограда и подложка.
 * По нему план показывает всё целиком, включая трибуны за территорией.
 */
export function planBounds(p: Project): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = p.ground.cx - p.ground.l / 2;
  let x1 = p.ground.cx + p.ground.l / 2;
  let y0 = p.ground.cy - p.ground.w / 2;
  let y1 = p.ground.cy + p.ground.w / 2;
  for (const m of p.masts) {
    x0 = Math.min(x0, m.x);
    x1 = Math.max(x1, m.x);
    y0 = Math.min(y0, m.y);
    y1 = Math.max(y1, m.y);
  }
  for (const band of standBands(p)) {
    x0 = Math.min(x0, band.from[0]);
    x1 = Math.max(x1, band.to[0]);
    y0 = Math.min(y0, band.from[1]);
    y1 = Math.max(y1, band.to[1]);
  }
  for (const span of fenceSpans(p)) {
    for (const [x, y] of [span.from, span.to]) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  // Подложка может быть шире площадки: план показывает и её, чтобы чертёж было видно целиком.
  if (p.underlay?.visible && p.underlay.mPerPx > 0 && p.underlay.width > 0 && p.underlay.height > 0) {
    const b = underlayBounds(p.underlay);
    x0 = Math.min(x0, b.x0);
    x1 = Math.max(x1, b.x1);
    y0 = Math.min(y0, b.y0);
    y1 = Math.max(y1, b.y1);
  }
  return { x0, y0, x1, y1 };
}

export function fitCamera(p: Project, width: number, height: number, padding: number): Camera {
  const { x0, x1, y0, y1 } = planBounds(p);
  const scale = Math.min((width - padding * 2) / (x1 - x0), (height - padding * 2) / (y1 - y0));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale: Math.max(0.2, scale) };
}

export const toScreen = (c: Camera, w: number, h: number, x: number, y: number): [number, number] => [
  w / 2 + (x - c.x) * c.scale,
  h / 2 - (y - c.y) * c.scale,
];
export const toWorld = (c: Camera, w: number, h: number, sx: number, sy: number): [number, number] => [
  c.x + (sx - w / 2) / c.scale,
  c.y - (sy - h / 2) / c.scale,
];

export function drawPlan(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  project: Project,
  outcome: Outcome | null,
  map: MapField,
  style: PlanStyle,
): void {
  const theme = THEMES[style.theme];
  const S = (x: number, y: number) => toScreen(camera, width, height, x, y);
  ctx.save();
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Подложка лежит под всем остальным: по ней выставляют поле и мачты по факту.
  const underlay = project.underlay;
  const veiled = !!(underlay?.visible && imageFor(underlay.image) !== null);
  if (underlay?.visible) drawUnderlay(ctx, underlay, camera, width, height, theme);
  drawGround(ctx, project, map, style, theme, S, veiled);
  if (!hallOf(project)) drawStands(ctx, project, style, theme, S);
  // В зале ограда по участку не нужна: её место занимают стены.
  if (!hallOf(project)) drawFence(ctx, project, theme, S);
  drawHall(ctx, project, theme, S);
  drawPitch(ctx, project, camera, theme, S, !style.layers.map, veiled);
  // Полоса «опоры нельзя» нужна только там, где опоры вообще есть: в зале её нет.
  if (style.zone && !hallOf(project)) drawMastBand(ctx, project, style, theme, S);
  if (style.layers.lines) drawContours(ctx, map, style, theme, S);
  if (style.layers.rays) drawRays(ctx, project, theme, S, style.text);
  if (style.layers.values && outcome) drawValues(ctx, outcome, map, camera, style, S);
  if (style.calib?.length) drawCalib(ctx, style.calib, theme, S);
  drawPicked(ctx, project, style, theme, S);
  drawMasts(ctx, project, style, theme, S);
  ctx.restore();
}

type Project2 = (x: number, y: number) => [number, number];

/**
 * Полоса 5 м вокруг поля: по правилам FIFA и СП 440 опоры в ней ставить нельзя —
 * игрок выбегает за линию и налетает на мачту.
 */
function drawMastBand(ctx: CanvasRenderingContext2D, p: Project, style: PlanStyle, theme: Theme, S: Project2) {
  const { pitch } = p;
  const band = MAST_BAND;
  const [x0, y0] = S(pitch.cx - pitch.l / 2 - band, pitch.cy + pitch.w / 2 + band);
  const [x1, y1] = S(pitch.cx + pitch.l / 2 + band, pitch.cy - pitch.w / 2 - band);
  const [ix0, iy0] = S(pitch.cx - pitch.l / 2, pitch.cy + pitch.w / 2);
  const [ix1, iy1] = S(pitch.cx + pitch.l / 2, pitch.cy - pitch.w / 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.rect(ix0, iy0, ix1 - ix0, iy1 - iy0);
  ctx.fillStyle = theme.pickSoft;
  ctx.globalAlpha = 0.18;
  ctx.fill('evenodd');
  ctx.globalAlpha = 1;
  ctx.strokeStyle = theme.pick;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (style.labels && style.text >= 11) {
    ctx.fillStyle = theme.pick;
    ctx.font = `600 ${Math.max(10, style.text - 3)}px ${NUMBERS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`зона ${band} м: опоры нельзя`, x0 + 6, y0 - 4);
  }
  ctx.restore();
}

function drawUnderlay(ctx: CanvasRenderingContext2D, u: Underlay, camera: Camera, width: number, height: number, theme: Theme) {
  const image = imageFor(u.image);
  if (!image) return;
  const [cx, cy] = toScreen(camera, width, height, u.cx, u.cy);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, u.opacity));
  ctx.translate(cx, cy);
  // Мир растёт вверх, экран — вниз: поворот меняет знак.
  ctx.rotate((-u.rotation * DEG));
  const k = camera.scale * u.mPerPx;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (-u.width / 2) * k, (-u.height / 2) * k, u.width * k, u.height * k);
  ctx.globalAlpha = 1;
  // Рамка: видно, где кончается чертёж, даже если он светлый.
  const c = underlayCorners(u);
  ctx.beginPath();
  c.forEach(([x, y], i) => {
    const [sx, sy] = toScreen(camera, width, height, x, y);
    if (i) ctx.lineTo(sx, sy);
    else ctx.moveTo(sx, sy);
  });
  ctx.closePath();
  ctx.strokeStyle = theme.ink;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.restore();
}

function drawGround(ctx: CanvasRenderingContext2D, p: Project, map: MapField, style: PlanStyle, theme: Theme, S: Project2, veiled = false) {
  const g = p.ground;
  const [x0, y0] = S(g.cx - g.l / 2, g.cy + g.w / 2);
  const [x1, y1] = S(g.cx + g.l / 2, g.cy - g.w / 2);
  // Подложка просвечивает через заливку: иначе чертёж прячется под картой.
  ctx.globalAlpha = veiled ? 0.55 : 1;
  if (!style.layers.map) {
    ctx.fillStyle = theme.ground;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = 1;
    return;
  }
  const colors = bandColors(map.levels.length, style.theme);
  ctx.fillStyle = css(colors[0]!);
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  map.loops.forEach((loops, i) => {
    ctx.fillStyle = css(colors[i + 1]!);
    ctx.beginPath();
    for (const loop of loops) tracePath(ctx, loop, map, S, false);
    ctx.fill('evenodd');
  });
  ctx.globalAlpha = 1;
}

function mapPoint(map: MapField, i: number, j: number): [number, number] {
  const r = map.rect;
  return [r.cx - r.l / 2 + (i / (map.nx - 1)) * r.l, r.cy - r.w / 2 + (j / (map.ny - 1)) * r.w];
}

function tracePath(ctx: CanvasRenderingContext2D, loop: Loop, map: MapField, S: Project2, skipBorder: boolean) {
  const n = loop.points.length / 2;
  let down = false;
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    const [wx, wy] = mapPoint(map, loop.points[i * 2]!, loop.points[i * 2 + 1]!);
    const [x, y] = S(wx, wy);
    if (down) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    down = !(skipBorder && loop.border[i]);
  }
  if (!skipBorder) ctx.closePath();
}

/** Трибуны на плане: полосы от первого ряда до последнего — вдоль бровок и за воротами. */
function drawStands(ctx: CanvasRenderingContext2D, p: Project, style: PlanStyle, theme: Theme, S: Project2) {
  const bands = standBands(p);
  if (bands.length === 0) return;
  ctx.save();
  for (const band of bands) {
    const [x0, y0] = S(band.from[0], band.to[1]);
    const [x1, y1] = S(band.to[0], band.from[1]);
    const w = x1 - x0;
    const h = y1 - y0;
    ctx.fillStyle = theme.ink;
    ctx.globalAlpha = 0.08;
    ctx.fillRect(x0, y0, w, h);
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(x0, y0, w, h);
    ctx.setLineDash([]);
    // Подпись ставим только на длинных полосах: у ворот она мешала бы читать разметку.
    if (band.along === 'x' && style.labels && style.text >= 11) {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = theme.ink;
      ctx.font = `600 ${Math.max(9, style.text - 3)}px ${NUMBERS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(band.name, x0 + 4, (y0 + y1) / 2);
    }
  }
  ctx.restore();
}

/**
 * Ограда на плане: сетка — пунктиром, глухой забор — плотной линией. Видно, с каких сторон
 * она стоит и насколько отодвинута от поля.
 */
function drawFence(ctx: CanvasRenderingContext2D, p: Project, theme: Theme, S: Project2) {
  const cfg = fenceOf(p);
  const spans = fenceSpans(p);
  if (!cfg.enabled || spans.length === 0) return;
  ctx.save();
  ctx.strokeStyle = theme.ink;
  ctx.globalAlpha = cfg.opaque ? 0.62 : 0.38;
  ctx.lineWidth = cfg.opaque ? 2 : 1;
  if (!cfg.opaque) ctx.setLineDash([7, 6]);
  ctx.beginPath();
  for (const span of spans) {
    const [x0, y0] = S(span.from[0], span.from[1]);
    const [x1, y1] = S(span.to[0], span.to[1]);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Зал: контур стен и ленты остекления. Стены не светотехника, но по ним видно габарит
 * помещения, а по окнам — куда нельзя ставить прожекторы вплотную.
 */
function drawHall(ctx: CanvasRenderingContext2D, p: Project, theme: Theme, S: Project2) {
  const hall = hallOf(p);
  if (!hall) return;
  const { ground } = p;
  const x0 = ground.cx - ground.l / 2;
  const x1 = ground.cx + ground.l / 2;
  const y0 = ground.cy - ground.w / 2;
  const y1 = ground.cy + ground.w / 2;
  const [ax, ay] = S(x0, y0);
  const [bx, by] = S(x1, y1);
  ctx.save();
  ctx.strokeStyle = theme.mastEdge;
  ctx.lineWidth = 4;
  ctx.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
  ctx.strokeStyle = theme.chalk;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
  if (hall.windows) {
    const win = hall.windows;
    ctx.strokeStyle = '#8fc6e8';
    ctx.lineWidth = 5;
    ctx.setLineDash([9, 5]);
    const band = (from: [number, number], to: [number, number]) => {
      const [fx, fy] = S(from[0], from[1]);
      const [tx, ty] = S(to[0], to[1]);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    };
    if (win.sides.near) band([x0, y1], [x1, y1]);
    if (win.sides.far) band([x0, y0], [x1, y0]);
    if (win.sides.left) band([x0, y0], [x0, y1]);
    if (win.sides.right) band([x1, y0], [x1, y1]);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawPitch(ctx: CanvasRenderingContext2D, p: Project, camera: Camera, theme: Theme, S: Project2, turf: boolean, veiled = false) {
  const { pitch } = p;
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const width = along ? pitch.w : pitch.l;
  const sport = sportOf(p);
  const marks = pitchMarks(length, width, sport.id);
  const [cx, cy] = S(pitch.cx, pitch.cy);
  const k = camera.scale;
  ctx.save();
  ctx.translate(cx, cy);
  if (!along) ctx.rotate(-Math.PI / 2);
  if (turf) {
    ctx.globalAlpha = veiled ? 0.45 : 1;
    if (marks.stripes > 0) {
      // Газон в полосах.
      const step = length / marks.stripes;
      for (let i = 0; i < marks.stripes; i++) {
        ctx.fillStyle = i % 2 ? theme.turfStripe : theme.turf;
        ctx.fillRect((-length / 2 + i * step) * k, (-width / 2) * k, step * k + 0.5, width * k);
      }
    } else {
      // Зал — доски, открытая площадка — тартан, полос стрижки нет.
      ctx.fillStyle = sport.place === 'hall' ? theme.court : theme.hard;
      ctx.fillRect((-length / 2) * k, (-width / 2) * k, length * k, width * k);
    }
    ctx.globalAlpha = 1;
  }
  const path = new Path2D();
  for (const line of marks.lines) {
    line.forEach(([x, y], i) => (i ? path.lineTo(x * k, -y * k) : path.moveTo(x * k, -y * k)));
  }
  for (const line of marks.dashed) {
    line.forEach(([x, y], i) => (i ? path.lineTo(x * k, -y * k) : path.moveTo(x * k, -y * k)));
  }
  for (const a of marks.arcs) {
    path.moveTo((a.x + a.r * Math.cos(a.from * DEG)) * k, -(a.y + a.r * Math.sin(a.from * DEG)) * k);
    path.arc(a.x * k, -a.y * k, a.r * k, -a.from * DEG, -a.to * DEG, true);
  }
  const w = Math.min(2.4, Math.max(1, 0.12 * k));
  ctx.strokeStyle = theme.chalkEdge;
  ctx.lineWidth = w + 1.6;
  ctx.stroke(path);
  ctx.strokeStyle = theme.chalk;
  ctx.lineWidth = w;
  ctx.stroke(path);
  // Штриховые линии (9 м в гандболе, полукруг штрафной в баскетболе) — отдельно.
  const dashed = new Path2D();
  for (const line of marks.dashed) {
    line.forEach(([x, y], i) => (i ? dashed.lineTo(x * k, -y * k) : dashed.moveTo(x * k, -y * k)));
  }
  ctx.setLineDash([Math.max(3, 0.35 * k), Math.max(3, 0.3 * k)]);
  ctx.stroke(dashed);
  ctx.setLineDash([]);
  // Сетка поперёк площадки: волейбол и теннис.
  if (marks.net) {
    const half = marks.net.length / 2;
    ctx.beginPath();
    ctx.moveTo(0, -half * k);
    ctx.lineTo(0, half * k);
    ctx.lineWidth = w * 2.2;
    ctx.stroke();
    ctx.lineWidth = w;
  }
  // Кольца баскетбола: щит линией, кольцо кружком.
  for (const hoop of marks.hoops ?? []) {
    ctx.beginPath();
    ctx.moveTo(hoop.board * k, (-hoop.boardWidth / 2) * k);
    ctx.lineTo(hoop.board * k, (hoop.boardWidth / 2) * k);
    ctx.lineWidth = w * 2.6;
    ctx.stroke();
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(hoop.x * k, 0, Math.max(2, 0.225 * k), 0, 7);
    ctx.stroke();
  }
  ctx.fillStyle = theme.chalk;
  for (const [x, y] of marks.spots) {
    ctx.beginPath();
    ctx.arc(x * k, -y * k, Math.max(1.4, 0.13 * k), 0, 7);
    ctx.fill();
  }
  // Ворота за линией — только у футбола.
  ctx.lineWidth = w;
  for (const s of marks.goal.width > 0 ? [-1, 1] : []) {
    const { width: gw, depth } = marks.goal;
    ctx.strokeRect(((s * length) / 2 + (s < 0 ? -depth : 0)) * k, (-gw / 2) * k, depth * k, gw * k);
  }
  ctx.restore();
}

function drawContours(ctx: CanvasRenderingContext2D, map: MapField, style: PlanStyle, theme: Theme, S: Project2) {
  ctx.lineWidth = style.layers.map ? 0.9 : 1.2;
  const colors = bandColors(map.levels.length, style.theme);
  const labels: { x: number; y: number; a: number; text: string; band: number }[] = [];
  map.loops.forEach((loops, i) => {
    ctx.strokeStyle = style.layers.map ? theme.contour : css(colors[i + 1]!);
    ctx.beginPath();
    for (const loop of loops) tracePath(ctx, loop, map, S, true);
    ctx.stroke();
    if (style.labels) {
      for (const loop of loops) {
        const spot = labelSpot(loop, map, S, labels);
        if (spot) labels.push({ ...spot, text: lux(map.levels[i]!, Number.isInteger(map.levels[i]) ? 0 : 1), band: i + 1 });
      }
    }
  });
  ctx.font = `700 ${style.text + 1}px ${NUMBERS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of labels) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.a);
    const w = ctx.measureText(l.text).width + 6;
    const fill = style.layers.map ? colors[l.band]! : null;
    ctx.fillStyle = fill ? css(fill) : theme.inkHalo;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -(style.text + 2) / 2, w, style.text + 2, 3);
    ctx.fill();
    ctx.fillStyle = fill && isLight(fill) ? '#14221a' : fill ? '#ffffff' : theme.ink;
    ctx.fillText(l.text, 0, 1);
    ctx.restore();
  }
}

/** Место подписи: самый прямой участок достаточно длинного контура вдали от других подписей. */
function labelSpot(loop: Loop, map: MapField, S: Project2, taken: { x: number; y: number }[]) {
  const n = loop.points.length / 2;
  if (n < 24) return null;
  const at = (k: number): [number, number] => {
    const i = ((k % n) + n) % n;
    const [wx, wy] = mapPoint(map, loop.points[i * 2]!, loop.points[i * 2 + 1]!);
    return S(wx, wy);
  };
  let best: { x: number; y: number; a: number } | null = null;
  let score = -Infinity;
  for (let k = 0; k < n; k += 3) {
    if (loop.border[k] || loop.border[(k + 4) % n] || loop.border[(k + n - 4) % n]) continue;
    const [ax, ay] = at(k - 4);
    const [bx, by] = at(k + 4);
    const [x, y] = at(k);
    const chord = Math.hypot(bx - ax, by - ay);
    const bend = Math.hypot(x - (ax + bx) / 2, y - (ay + by) / 2);
    if (chord < 26) continue;
    const gap = taken.reduce((m, t) => Math.min(m, Math.hypot(t.x - x, t.y - y)), 200);
    if (gap < 40) continue;
    const s = gap * 0.1 - bend * 6 - Math.abs(by - ay) * 0.08;
    if (s > score) {
      score = s;
      let a = Math.atan2(by - ay, bx - ax);
      if (a > Math.PI / 2) a -= Math.PI;
      if (a < -Math.PI / 2) a += Math.PI;
      best = { x, y, a };
    }
  }
  return best;
}

function drawRays(ctx: CanvasRenderingContext2D, p: Project, theme: Theme, S: Project2, text: number) {
  ctx.strokeStyle = theme.ray;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const l of p.luminaires) {
    const [x0, y0] = S(l.pos[0], l.pos[1]);
    const [x1, y1] = S(l.aim[0], l.aim[1]);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
  ctx.strokeStyle = theme.chalkEdge;
  ctx.lineWidth = 3;
  const crosses = new Path2D();
  for (const l of p.luminaires) {
    const [x, y] = S(l.aim[0], l.aim[1]);
    crosses.moveTo(x - 3.5, y);
    crosses.lineTo(x + 3.5, y);
    crosses.moveTo(x, y - 3.5);
    crosses.lineTo(x, y + 3.5);
  }
  ctx.stroke(crosses);
  ctx.strokeStyle = theme.aim;
  ctx.lineWidth = 1.3;
  ctx.stroke(crosses);

  // Номер прожектора у его точки прицеливания: видно, куда светит каждый.
  if (p.luminaires.length <= 48 && text >= 9) {
    ctx.font = `600 ${Math.max(9, text - 3)}px ${NUMBERS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const size = Math.max(9, text - 3);
    for (const m of p.masts) {
      p.luminaires
        .filter((l) => l.mastId === m.id)
        .forEach((l, i) => {
          const [x, y] = S(l.aim[0], l.aim[1]);
          const label = String(i + 1);
          ctx.lineWidth = 3;
          ctx.strokeStyle = theme.inkHalo;
          ctx.strokeText(label, x + 4, y - 3);
          ctx.fillStyle = theme.aim;
          ctx.fillText(label, x + 4, y - 3 - size * 0.1);
        });
    }
  }
}

function drawValues(
  ctx: CanvasRenderingContext2D,
  outcome: Outcome,
  map: MapField,
  camera: Camera,
  style: PlanStyle,
  S: Project2,
) {
  const { shown: grid, shownValues: values } = outcome;
  const stepX = (grid.rect.l / (grid.edge ? grid.nx - 1 : grid.nx)) * camera.scale;
  const stepY = (grid.rect.w / (grid.edge ? grid.ny - 1 : grid.ny)) * camera.scale;
  let low = 0;
  let high = 0;
  values.forEach((v, i) => {
    if (v < values[low]!) low = i;
    if (v > values[high]!) high = i;
  });
  const digits = values[high]! < 100 && stepX > 34 ? 1 : 0;
  const colors = bandColors(map.levels.length, style.theme);
  const size = style.text;
  ctx.font = `600 ${size}px ${NUMBERS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const roomy = stepX >= String(Math.round(values[high]!)).length * size * 0.42 + 4 && stepY >= size;
  for (let j = 0; j < grid.ny; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const k = j * grid.nx + i;
      const special = k === low || k === high;
      const [wx, wy] = gridPoint(grid, i, j);
      const [x, y] = S(wx, wy);
      const band = colors[map.bandOf(values[k]!)]!;
      const dark = style.layers.map ? isLight(band) : style.theme === 'paper';
      if (!roomy && !special) {
        ctx.fillStyle = dark ? 'rgb(20 34 26 / 0.7)' : 'rgb(255 255 255 / 0.7)';
        ctx.fillRect(x - 1, y - 1, 2, 2);
        continue;
      }
      const text = lux(values[k]!, digits);
      if (special) {
        const label = `${k === low ? 'мин' : 'макс'} ${text}`;
        ctx.font = `700 ${size + 1}px ${NUMBERS}`;
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = k === low ? '#14221a' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - size * 0.8, w, size * 1.6, 4);
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = k === low ? 'rgb(255 255 255 / 0.65)' : 'rgb(20 34 26 / 0.6)';
        ctx.stroke();
        ctx.fillStyle = k === low ? '#ffffff' : '#14221a';
        ctx.fillText(label, x, y + 0.5);
        ctx.font = `600 ${size}px ${NUMBERS}`;
      } else {
        ctx.fillStyle = dark ? 'rgb(20 34 26 / 0.92)' : 'rgb(255 255 255 / 0.92)';
        ctx.fillText(text, x, y + 0.5);
      }
    }
  }
}

/** Отметки калибровки подложки: по ним задают масштаб чертежа. */
function drawCalib(ctx: CanvasRenderingContext2D, points: [number, number][], theme: Theme, S: Project2) {
  ctx.save();
  if (points.length === 2) {
    const [a, b] = points as [[number, number], [number, number]];
    ctx.beginPath();
    ctx.moveTo(...S(a[0], a[1]));
    ctx.lineTo(...S(b[0], b[1]));
    ctx.strokeStyle = theme.pick;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const [x, y] of points) {
    const [sx, sy] = S(x, y);
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, 7);
    ctx.fillStyle = theme.pick;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.inkHalo;
    ctx.stroke();
  }
  ctx.restore();
}

function drawPicked(ctx: CanvasRenderingContext2D, p: Project, style: PlanStyle, theme: Theme, S: Project2) {
  const active = p.luminaires.filter((l) => style.picked.has(l.id));
  const linked = p.luminaires.filter((l) => style.linked.has(l.id) && !style.picked.has(l.id));
  if (active.length > 0 && active.length <= 6) {
    for (const l of active) {
      const spot = beamFootprint(p, l);
      if (spot.length < 3) continue;
      ctx.beginPath();
      spot.forEach(([x, y], i) => {
        const [sx, sy] = S(x, y);
        if (i) ctx.lineTo(sx, sy);
        else ctx.moveTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = theme.pickSoft;
      ctx.fill();
      ctx.strokeStyle = theme.pick;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  const strands = (lamps: Luminaire[], width: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (const l of lamps) {
      const [x0, y0] = S(l.pos[0], l.pos[1]);
      const [x1, y1] = S(l.aim[0], l.aim[1]);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.strokeStyle = theme.inkHalo;
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = theme.pick;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  strands(linked, 1, 0.55);
  strands(active, 1.4, 1);
  for (const [lamps, r] of [[linked, 3], [active, 5]] as const) {
    for (const l of lamps) {
      const [x, y] = S(l.aim[0], l.aim[1]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = theme.pick;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.inkHalo;
      ctx.stroke();
    }
  }
  if (style.hover?.kind === 'lamp') {
    const l = p.luminaires.find((q) => q.id === style.hover!.id);
    if (l) {
      const [x, y] = S(l.aim[0], l.aim[1]);
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, 7);
      ctx.strokeStyle = theme.pick;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawMasts(ctx: CanvasRenderingContext2D, p: Project, style: PlanStyle, theme: Theme, S: Project2) {
  // В сценах с сотнями опор подписи превращаются в кашу: тогда только точки.
  const labelled = style.labels && p.masts.length <= 24;
  // В зале без мачт точки установки — подвесы: квадрат вместо круга.
  const hung = hallOf(p) !== null && hallOf(p)!.mount !== 'mast';
  for (const m of p.masts) {
    const [x, y] = S(m.x, m.y);
    const active = style.mastId === m.id;
    const hover = style.hover?.kind === 'mast' && style.hover.id === m.id;
    if (!labelled) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, 7);
      ctx.fillStyle = theme.mast;
      ctx.fill();
      continue;
    }
    if (hung) {
      const r = active || hover ? 7 : 6;
      ctx.beginPath();
      ctx.rect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = active ? theme.pick : theme.mast;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = hover && !active ? theme.pick : theme.mastEdge;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, 7);
      ctx.fillStyle = theme.mastEdge;
      ctx.fill();
    } else {
    ctx.beginPath();
    ctx.arc(x, y, active || hover ? 9 : 7.5, 0, 7);
    ctx.fillStyle = active ? theme.pick : theme.mast;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hover && !active ? theme.pick : theme.mastEdge;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, 7);
    ctx.fillStyle = theme.mastEdge;
    ctx.fill();
    }

    // Подпись уходит от поля, чтобы не закрывать карту.
    const dx = m.x - p.pitch.cx;
    const dy = m.y - p.pitch.cy;
    const side = Math.abs(dy) > p.pitch.w / 2 ? 0 : Math.sign(dx);
    const count = p.luminaires.filter((l) => l.mastId === m.id).length;
    const size = style.text + 3;
    const lines = [m.name, `${count} шт., ${lux(m.h, Number.isInteger(m.h) ? 0 : 1)} м`];
    ctx.textAlign = side > 0 ? 'left' : side < 0 ? 'right' : 'center';
    ctx.textBaseline = 'middle';
    const tx = x + side * 14;
    const top = side ? y - size * 0.45 : dy > 0 ? y - size * 1.9 : y + size * 1.25;
    lines.forEach((text, i) => {
      ctx.font = `${i ? 500 : 800} ${i ? size - 1 : size + 2}px ${NUMBERS}`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = theme.inkHalo;
      ctx.strokeText(text, tx, top + i * (size + 1));
      ctx.fillStyle = active ? theme.pick : theme.ink;
      ctx.fillText(text, tx, top + i * (size + 1));
    });
  }
}

/** След луча на земле: граница, где сила света вдвое меньше наибольшей. */
export function beamFootprint(p: Project, l: Luminaire): [number, number][] {
  const type = typeOf(p, l);
  if (!type || luminaireFlux(l, type) <= 0) return [];
  const table = tableOf(type);
  const f = frameFromAim(l.pos, l.aim, l.roll);
  const peak = table.data.reduce((a, b) => Math.max(a, b), 0);
  const out: [number, number][] = [];
  for (let c = 0; c < 360; c += 6) {
    const cx = Math.cos(c * DEG);
    const cy = Math.sin(c * DEG);
    let g = 0;
    while (g < 85 && intensityAt(table, Math.cos((g + 0.5) * DEG), cx, cy) >= peak / 2) g += 0.5;
    const s = Math.sin(g * DEG);
    const k = Math.cos(g * DEG);
    const d = [0, 1, 2].map((i) => f.dir[i]! * k + (f.x[i]! * cx + f.y[i]! * cy) * s);
    const reach = d[2]! < -0.03 ? Math.min(400, -l.pos[2] / d[2]!) : 400;
    out.push([l.pos[0] + d[0]! * reach, l.pos[1] + d[1]! * reach]);
  }
  return out;
}
