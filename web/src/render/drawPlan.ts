/** Draws the plan view; shared by the interactive view and the printed report. */
import { standRect } from '../calc/occlusion';
import { roofLabel } from '../calc/roof';
import { aimPoint } from '../calc/orientation';
import type { Area, Building, Decor, Grid, Room, Shell, Stand, Vec3 } from '../model';
import { pitchFrame } from '../project/frame';
import type { Mast } from '../project/edit';
import { color, formatLux, grayLevel, heatCanvas, isoLevels, short } from './colormap';
import { isoSegments } from './isolines';
import { markingsFor } from './markings';

export interface View {
  /** World point at the canvas centre and pixels per metre. */
  cx: number;
  cy: number;
  scale: number;
}

export interface PlanScene {
  field?: Area;
  raster?: { grid: Grid; nx: number; ny: number; values: Float64Array };
  grid?: { grid: Grid; values: ArrayLike<number> };
  /**
   * Every calculation plane of the project: the one whose numbers are shown carries the heat and
   * the table, the others are drawn as outlines with their names, so the plan says where the light
   * is judged besides the selected surface.
   */
  planes?: { grid: Grid; selected: boolean }[];
  masts: Mast[];
  stands?: Stand[];
  /** Забор по периметру: высота и отступ от кромки, м. Рисуется пунктиром, в расчёт не входит. */
  fence?: { height: number; distance: number };
  /** Blocks that shade the pitch, as boxes on the ground. */
  buildings?: Building[];
  /** Ready-made 3D models standing on the site; a click picks them by their footprint. */
  decor?: Decor[];
  /** A room: the plan shows its walls and dimensions as well as the markings of its floor. */
  room?: Room;
  /** The underlay of the floor: football, basketball, a rink — see render/markings. */
  marking?: string;
  /**
   * The underlay of the selected plane when it has one of its own: a volleyball court on a plane
   * inside a hall, drawn over the lines of the floor so the reader sees what is judged here.
   */
  planeMarking?: { area: Area; marking: string };
  /** A tent or dome from the drawing: its footprint is drawn around the pitch. */
  shell?: Shell;
  /** Lines of an imported drawing, x1 y1 x2 y2 in world metres. */
  underlay?: number[];
  /** Name tags of the masts; on by default. */
  labels?: boolean;
  /** Height of the plane the aim points lie on. */
  ground: number;
  selectedMast?: number;
  selectedLum?: number;
  /** Groups of luminaires: a coloured ring around the mounting point of every group member. */
  groups?: { id: string; color: string; points: [number, number][] }[];
  selectedGroup?: string;
  scaleMax: number;
  show: { heat: boolean; isolines: boolean; values: boolean; aims: boolean; shadows?: boolean };
  /** Share of the direct light each cell loses to solids, row-major over the grid. */
  shadow?: { grid: Grid; nx: number; ny: number; values: ArrayLike<number> };
  /**
   * The object the user has picked, drawn with a bright outline: a stand, a block or a model is
   * picked by a click just like a mast, and the picture has to show which one it was.
   */
  picked?: { kind: 'stand' | 'building' | 'decor' | 'plane'; index?: number; id?: string };
  /** White surroundings for the printed report. */
  paper?: boolean;
  /** The false colours in shades of grey: the sheet for a black-and-white printer. */
  heatGray?: boolean;
  legend?: boolean;
}

/** Where the share of lost light starts to be painted: a stand that takes a tenth is not a problem. */
export const SHADOW_EDGE = 0.15;

/** Pixels per grid cell in the shadow picture: fine enough for a thin hatch. */
const SHADOW_SCALE = 8;

/**
 * Where solids cut the direct light: a dark wash with a light hatch, so that the cut zone reads
 * both on the bright patches and on the dark ones. The share of lost light sets its strength.
 */
export function shadowCanvas(values: ArrayLike<number>, nx: number, ny: number): HTMLCanvasElement {
  const mask = document.createElement('canvas');
  mask.width = nx;
  mask.height = ny;
  const mctx = mask.getContext('2d')!;
  const image = mctx.createImageData(nx, ny);
  for (let k = 0; k < nx * ny; k++) {
    const share = Math.min(1, Math.max(0, (values[k] - SHADOW_EDGE / 3) / (0.45 - SHADOW_EDGE / 3)));
    image.data[k * 4] = 3;
    image.data[k * 4 + 1] = 6;
    image.data[k * 4 + 2] = 12;
    image.data[k * 4 + 3] = Math.round(share * 200);
  }
  mctx.putImageData(image, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = nx * SHADOW_SCALE;
  canvas.height = ny * SHADOW_SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);

  // Diagonal hatch, sized in cells so that it does not depend on the zoom of the plan.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 4 * SHADOW_SCALE;
  const tctx = tile.getContext('2d')!;
  tctx.strokeStyle = 'rgba(226,240,255,0.42)';
  tctx.lineWidth = SHADOW_SCALE * 0.45;
  tctx.beginPath();
  tctx.moveTo(0, tile.height);
  tctx.lineTo(tile.width, 0);
  tctx.stroke();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Walls, the dimension chain, the roof lines and the working plane of a room. */
function drawRoom(
  ctx: CanvasRenderingContext2D,
  room: Room,
  paper: boolean,
  screen: (x: number, y: number) => [number, number],
) {
  const ink = paper ? '#3a4254' : 'rgba(220,232,255,0.85)';
  const faint = paper ? 'rgba(58,66,84,0.55)' : 'rgba(180,200,240,0.5)';
  const c = ctx.canvas;
  // Frame is drawn by the caller; here only the labels, inside the picture.
  const text = (s: string, x: number, y: number) => {
    ctx.font = "600 11px 'Inter Variable', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(s).width + 10;
    ctx.fillStyle = paper ? 'rgba(255,255,255,0.9)' : 'rgba(10,14,22,0.8)';
    ctx.fillRect(x - width / 2, y - 8, width, 16);
    ctx.fillStyle = ink;
    ctx.fillText(s, x, y);
  };
  void faint;
  void c;
  text(`${room.length} × ${room.width} м`, c.width / 2, 18);
  text(`h ${room.height} м · РП ${room.plane} м`, c.width / 2, 38);

  const roof = room.roof;
  if (!roof || roof.kind === 'flat' || roof.rise < 0.02) return;
  const [cx, cy] = room.center ?? [0, 0];
  const hl = room.length / 2;
  const hw = room.width / 2;
  const alongX = (roof.ridge ?? 'x') === 'x';
  const line = (a: [number, number], b: [number, number]) => {
    const [x1, y1] = screen(a[0], a[1]);
    const [x2, y2] = screen(b[0], b[1]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = paper ? 'rgba(58,66,84,0.8)' : 'rgba(186,210,255,0.65)';
  ctx.lineWidth = 1.2;
  if (roof.kind === 'shed') {
    // The high wall of a one-slope roof, where the water runs off the other way.
    if (alongX) line([cx - hl, cy - hw], [cx + hl, cy - hw]);
    else line([cx - hl, cy - hw], [cx - hl, cy + hw]);
  } else if (roof.kind === 'gable' || roof.kind === 'vault') {
    if (alongX) line([cx - hl, cy], [cx + hl, cy]);
    else line([cx, cy - hw], [cx, cy + hw]);
  } else if (roof.kind === 'hip') {
    // A hipped roof keeps a short ridge between the two ends, with hips from the corners.
    const cut = Math.max(0, (alongX ? room.length - room.width : room.width - room.length) / 2);
    const ridge: [[number, number], [number, number]] = alongX
      ? [[cx - cut, cy], [cx + cut, cy]]
      : [[cx, cy - cut], [cx, cy + cut]];
    line(ridge[0], ridge[1]);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      line([cx + (sx * hl), cy + (sy * hw)], alongX ? [cx + (sx * cut), cy] : [cx, cy + (sy * cut)]);
    }
  }
  ctx.restore();
  text(roofLabel(room), c.width / 2, 58);
}

export const toScreen = (v: View, w: number, h: number, x: number, y: number): [number, number] => [
  w / 2 + (x - v.cx) * v.scale,
  h / 2 - (y - v.cy) * v.scale,
];

export const toWorld = (v: View, w: number, h: number, px: number, py: number): [number, number] => [
  v.cx + (px - w / 2) / v.scale,
  v.cy - (py - h / 2) / v.scale,
];

/** Position of local (u, v) metres inside a rectangle. */
const inArea = (a: Area, u: number, v: number): [number, number] => [
  a.center[0] + a.ax[0] * u + a.ay[0] * v,
  a.center[1] + a.ax[1] * u + a.ay[1] * v,
];

/** Corners of each stand's footprint in world coordinates. */
export function standCorners(field: Area, stands: Stand[]): [number, number][][] {
  const frame = pitchFrame(field);
  return stands.map((s) => {
    const [u0, v0, u1, v1] = standRect(frame, s);
    return [frame.world(u0, v0), frame.world(u1, v0), frame.world(u1, v1), frame.world(u0, v1)];
  });
}

export function fitView(scene: Pick<PlanScene, 'field' | 'grid' | 'masts' | 'stands' | 'shell'>, w: number, h: number, pad = 36): View {
  const points: [number, number][] = scene.masts.map((m) => [m.x, m.y]);
  if (scene.shell) {
    const { center, length, width } = scene.shell;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) points.push([center[0] + (i * length) / 2, center[1] + (j * width) / 2]);
  }
  if (scene.field && scene.stands) points.push(...standCorners(scene.field, scene.stands).flat());
  // Without masts, leave room around the pitch to put some.
  const reach = scene.masts.length ? 1 : 1.25;
  for (const a of [scene.field, scene.grid?.grid]) {
    if (!a) continue;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      points.push(inArea(a, (reach * i * a.width) / 2, (reach * j * a.height) / 2));
    }
  }
  if (!points.length) return { cx: 0, cy: 0, scale: 5 };
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const legend = pad < 36 ? 0 : 56;
  const scale = Math.max(0.1, Math.min((w - 2 * pad - legend) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0)));
  return { cx: (x0 + x1) / 2 + legend / 2 / scale, cy: (y0 + y1) / 2, scale };
}

/** Footprint of a tent or dome, its dimensions, and the height of the shell. */
function drawShell(
  ctx: CanvasRenderingContext2D,
  shell: Shell,
  screen: (x: number, y: number) => [number, number],
  paper: boolean,
  w: number,
  _h: number,
) {
  const [cx, cy] = shell.center;
  const wall = shell.roof === 'open' || shell.roof === 'flat';
  const ring = (inset: number): [number, number][] =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) =>
      screen(cx + (i * (shell.length - 2 * inset)) / 2, cy + (j * (shell.width - 2 * inset)) / 2),
    );
  const outline = (points: [number, number][]) => {
    ctx.beginPath();
    points.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const outer = ring(0);
  const inner = ring(wall ? 0.3 : 0);
  if (wall) {
    // A real wall has a thickness: fill the band between its two faces.
    outline(outer);
    outline(inner);
    ctx.fillStyle = paper ? 'rgba(120,128,146,0.35)' : 'rgba(150,170,200,0.22)';
    ctx.fill('evenodd');
    outline(inner);
  } else {
    outline(outer);
    ctx.setLineDash([10, 6]);
  }
  ctx.lineWidth = wall ? 1.4 : 1.5;
  ctx.strokeStyle = paper ? '#7c8496' : 'rgba(178,198,228,0.85)';
  ctx.stroke();
  ctx.setLineDash([]);
  if (wall) {
    outline(outer);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = paper ? '#4d5566' : 'rgba(205,222,248,0.95)';
    ctx.stroke();
  }
  const text = `${shell.name}: ${short(shell.length)} × ${short(shell.width)} м, h ${short(shell.height)} м${
    shell.glazing ? `, окна ${Math.round(shell.glazing * 100)} %` : ''
  }${shell.roof === 'open' ? ', верх открыт' : ''}`;
  ctx.font = '12px system-ui, sans-serif';
  const width = ctx.measureText(text).width + 12;
  // Above the wall, where neither the wall itself nor the luminaires can cover the text.
  const left = Math.max(6, Math.min(Math.min(outer[0][0], outer[3][0]), w - width - 6));
  const bottom = Math.max(18, Math.min(outer[2][1], outer[3][1]) - 4);
  ctx.fillStyle = paper ? 'rgba(255,255,255,0.86)' : 'rgba(10,16,28,0.78)';
  ctx.fillRect(left, bottom - 18, width, 18);
  ctx.fillStyle = paper ? '#4c5470' : 'rgba(205,220,245,0.95)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 6, bottom - 9);
}

/** Strokes the markings of the object in `f` with the current styles. */
export function drawMarkings(
  ctx: CanvasRenderingContext2D,
  f: Area,
  screen: (x: number, y: number) => [number, number],
  marking?: string,
) {
  const long = f.width >= f.height;
  const at = (u: number, v: number) => screen(...(long ? inArea(f, u, v) : inArea(f, v, u)));
  const path = (points: [number, number][], close = false) => {
    ctx.beginPath();
    points.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (close) ctx.closePath();
    ctx.stroke();
  };
  for (const s of markingsFor(marking, Math.max(f.width, f.height), Math.min(f.width, f.height))) {
    ctx.setLineDash(s.kind !== 'dot' && s.dash ? [6, 4] : []);
    if (s.kind === 'dot') {
      ctx.beginPath();
      ctx.arc(...at(s.x, s.y), 2, 0, 2 * Math.PI);
      ctx.fill();
    } else if (s.kind === 'line') {
      path(s.points.map(([u, v]) => at(u, v)), s.close);
    } else {
      path(
        Array.from({ length: 41 }, (_, k) => {
          const a = s.from + ((s.to - s.from) * k) / 40;
          return at(s.x + s.r * Math.cos(a), s.y + s.r * Math.sin(a));
        }),
      );
    }
  }
}

export function drawPlan(ctx: CanvasRenderingContext2D, w: number, h: number, view: View, scene: PlanScene) {
  const screen = (x: number, y: number) => toScreen(view, w, h, x, y);
  const path = (points: [number, number][], close = false) => {
    ctx.beginPath();
    points.forEach(([x, y], k) => {
      const [px, py] = screen(x, y);
      if (k) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    if (close) ctx.closePath();
  };
  const corners = (a: Area) =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => inArea(a, (i * a.width) / 2, (j * a.height) / 2));

  ctx.fillStyle = scene.paper ? '#ffffff' : '#0a101c';
  ctx.fillRect(0, 0, w, h);

  if (scene.field) {
    path(corners(scene.field), true);
    // When the false colours cover only one plane, the rest of the lit area stays a readable
    // surface rather than a black hole: the eye still needs the masts, the markings and the walls.
    const partial = Boolean(scene.raster && scene.show.heat);
    ctx.fillStyle = scene.room
      ? scene.paper
        ? '#f2f3f5'
        : partial
          ? '#232d40'
          : '#161d2b'
      : partial
        ? '#235237'
        : '#1d4a2c';
    ctx.fill();
  }

  // Забор: пунктирный прямоугольник за кромкой поля — видно, где проходит ограждение площадки.
  if (scene.field && scene.fence) {
    const a = scene.field;
    const d = scene.fence.distance;
    const ring: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => inArea(a, (i * (a.width + 2 * d)) / 2, (j * (a.height + 2 * d)) / 2));
    path(ring, true);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = scene.paper ? '#8b93a3' : 'rgba(150, 170, 200, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (scene.buildings?.length) {
    for (const b of scene.buildings) {
      if (b.h <= 0.01) continue;
      const cos = Math.cos(b.angle);
      const sin = Math.sin(b.angle);
      const pts: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
        const [u, v] = [(i * b.w) / 2, (j * b.d) / 2];
        return screen(b.x + u * cos - v * sin, b.y + u * sin + v * cos);
      });
      path(pts, true);
      ctx.fillStyle = scene.paper ? '#e2e5ea' : '#232c3d';
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = scene.paper ? '#8b93a3' : 'rgba(160,178,210,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  if (scene.field && scene.stands?.length) {
    standCorners(scene.field, scene.stands).forEach((c, k) => {
      const stand = scene.stands![k];
      path(c, true);
      ctx.fillStyle = scene.paper ? '#dfe3ea' : stand.roof === undefined ? '#27324a' : '#323e5c';
      ctx.fill();
      // Rows of seats, along the longer edges.
      const along = stand.side === 'north' || stand.side === 'south';
      const [a, b, d] = along ? [c[0], c[1], c[3]] : [c[0], c[3], c[1]];
      const rows = Math.min(stand.rows, Math.floor((Math.hypot(d[0] - a[0], d[1] - a[1]) * view.scale) / 3));
      ctx.strokeStyle = scene.paper ? '#9aa3b5' : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 0.8;
      for (let r = 1; r < rows; r++) {
        const t = r / rows;
        const dx = (d[0] - a[0]) * t;
        const dy = (d[1] - a[1]) * t;
        path([[a[0] + dx, a[1] + dy], [b[0] + dx, b[1] + dy]]);
        ctx.stroke();
      }
    });
  }

  // Ready-made 3D models: their footprint is drawn, because a model that can be clicked has to be
  // seen first. The dashed circle is the same reach the click uses — no invisible targets.
  for (const model of scene.decor ?? []) {
    const reach = Math.max(3, 4 * (model.scale || 1));
    const [px, py] = screen(model.x, model.y);
    const r = Math.max(4, reach * view.scale);
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = scene.paper ? 'rgba(90,80,150,0.45)' : 'rgba(196,176,255,0.4)';
    ctx.lineWidth = 1;
    ctx.arc(px, py, r, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.rect(px - 3, py - 3, 6, 6);
    ctx.fillStyle = scene.paper ? '#6f5fb0' : '#c9b6ff';
    ctx.fill();
    ctx.strokeStyle = '#0e1521';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (scene.labels === false) continue;
    ctx.font = "600 11px 'Inter Variable', system-ui, sans-serif";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = scene.paper ? '#43386e' : '#d9ccff';
    ctx.fillText(model.name, px + 7, py - 9);
  }

  if (scene.shadow && scene.show.shadows && scene.shadow.values.length) {
    const { grid, nx, ny, values } = scene.shadow;
    const [ox, oy] = screen(...inArea(grid, -grid.width / 2, -grid.height / 2));
    const du = (grid.width / nx) * view.scale;
    const dv = (grid.height / ny) * view.scale;
    ctx.save();
    ctx.transform(grid.ax[0] * du, -grid.ax[1] * du, grid.ay[0] * dv, -grid.ay[1] * dv, ox, oy);
    ctx.imageSmoothingEnabled = true;
    // Cells, not pixels: the picture is rendered finer than the grid for the hatch.
    ctx.drawImage(shadowCanvas(values, nx, ny), 0, 0, nx, ny);
    ctx.restore();
    // The edge of the shadow, so that it reads on the bright patches as well as on the dark ones.
    const at = (i: number, j: number) =>
      screen(...inArea(grid, -grid.width / 2 + ((i + 0.5) * grid.width) / nx, -grid.height / 2 + ((j + 0.5) * grid.height) / ny));
    const edge = isoSegments(values, nx, ny, SHADOW_EDGE);
    if (edge.length) {
      ctx.beginPath();
      for (const [i0, j0, i1, j1] of edge) {
        ctx.moveTo(...at(i0, j0));
        ctx.lineTo(...at(i1, j1));
      }
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(158,209,255,0.85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  const raster = scene.raster;
  if (raster && scene.show.heat) {
    const { grid, nx, ny } = raster;
    const [ox, oy] = screen(...inArea(grid, -grid.width / 2, -grid.height / 2));
    const du = (grid.width / nx) * view.scale;
    const dv = (grid.height / ny) * view.scale;
    ctx.save();
    ctx.transform(grid.ax[0] * du, -grid.ax[1] * du, grid.ay[0] * dv, -grid.ay[1] * dv, ox, oy);
    ctx.globalAlpha = 0.9;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(heatCanvas(raster.values, nx, ny, scene.scaleMax, scene.heatGray), 0, 0);
    ctx.restore();
  }

  if (scene.field) {
    // The markings of the object, before the walls of a room so that the lines stay on the floor.
    ctx.strokeStyle = ctx.fillStyle = scene.room
      ? scene.paper
        ? 'rgba(60,70,90,0.55)'
        : 'rgba(255,255,255,0.5)'
      : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.2;
    drawMarkings(ctx, scene.field, screen, scene.marking);
  }

  if (scene.planeMarking) {
    // The plane's own underlay is drawn in the accent colour: it is the game of this surface, and
    // it must not be confused with the lines of the whole floor underneath.
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = scene.paper ? 'rgba(150,110,20,0.85)' : 'rgba(255,201,77,0.92)';
    ctx.lineWidth = 1.3;
    drawMarkings(ctx, scene.planeMarking.area, screen, scene.planeMarking.marking);
    ctx.restore();
  }

  if (scene.room) drawRoom(ctx, scene.room, scene.paper === true, screen);

  if (scene.underlay?.length) {
    ctx.beginPath();
    for (let k = 0; k < scene.underlay.length; k += 4) {
      ctx.moveTo(...screen(scene.underlay[k], scene.underlay[k + 1]));
      ctx.lineTo(...screen(scene.underlay[k + 2], scene.underlay[k + 3]));
    }
    ctx.strokeStyle = scene.paper ? 'rgba(60,70,95,0.55)' : 'rgba(180,200,240,0.4)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  if (raster && scene.show.isolines) {
    const { grid, nx, ny, values } = raster;
    // Raster sample k sits at the centre of cell k.
    const sample = (i: number, j: number) =>
      screen(...inArea(grid, -grid.width / 2 + ((i + 0.5) * grid.width) / nx, -grid.height / 2 + ((j + 0.5) * grid.height) / ny));
    ctx.font = "600 11px 'Inter Variable', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // One number per level, and none on top of another: a small canvas used to show a pile of tags.
    const placed: [number, number, number, number][] = [];
    const cramped = w < 460;
    for (const level of isoLevels(scene.scaleMax)) {
      const segments = isoSegments(values, nx, ny, level);
      if (!segments.length) continue;
      ctx.beginPath();
      for (const [i0, j0, i1, j1] of segments) {
        ctx.moveTo(...sample(i0, j0));
        ctx.lineTo(...sample(i1, j1));
      }
      ctx.strokeStyle = scene.show.heat ? 'rgba(0,0,0,0.75)' : color(level / scene.scaleMax);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      if (scene.show.values) continue; // the labels would collide with the point values
      const text = String(level);
      const width = ctx.measureText(text).width + 8;
      // The middle of the contour first, then anywhere along it that is still free.
      const start = Math.floor(segments.length / 2);
      let spot: [number, number] | null = null;
      for (let k = 0; k < segments.length; k++) {
        const [i0, j0] = segments[(start + k) % segments.length];
        const [px, py] = sample(i0, j0);
        if (px < width || px > w - width || py < 10 || py > h - 10) continue;
        const clash = placed.some(([x, y, pw, ph]) => px - width / 2 < x + pw + 3 && x < px + width / 2 + 3 && py - 8 < y + ph + 3 && y < py + 8 + 3);
        if (!clash) {
          spot = [px, py];
          break;
        }
      }
      // On a narrow screen the levels share the space: only the first three get a number.
      if (!spot || (cramped && placed.length >= 3)) continue;
      const [px, py] = spot;
      placed.push([px - width / 2, py - 8, width, 16]);
      ctx.fillStyle = 'rgba(10,14,22,0.82)';
      ctx.fillRect(px - width / 2, py - 8, width, 16);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, px, py);
    }
  }

  // The other planes first: their outlines and names, so a project with several surfaces reads at once.
  if (scene.planes?.length) {
    ctx.font = "600 10.5px 'Inter Variable', system-ui, sans-serif";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    for (const { grid, selected } of scene.planes) {
      if (selected) continue;
      path(corners(grid), true);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = scene.paper ? 'rgba(40,80,140,0.55)' : 'rgba(150,195,255,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      const [lx, ly] = screen(...inArea(grid, -grid.width / 2, grid.height / 2));
      const name = `${grid.name} · ${short(grid.width)} × ${short(grid.height)} м`;
      ctx.fillStyle = 'rgba(10,14,22,0.7)';
      const tw = ctx.measureText(name).width + 8;
      ctx.fillRect(lx + 3, ly - 15, tw, 14);
      ctx.fillStyle = scene.paper ? 'rgba(30,60,110,0.9)' : 'rgba(196,222,255,0.95)';
      ctx.fillText(name, lx + 7, ly - 3);
    }
  }

  if (scene.grid) {
    const { grid, values } = scene.grid;
    path(corners(grid), true);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    // The selected plane is named in the corner, so two rectangles are never confused.
    {
      const [lx, ly] = screen(...inArea(grid, -grid.width / 2, grid.height / 2));
      const name = `${grid.name} · ${short(grid.width)} × ${short(grid.height)} м`;
      ctx.font = "600 10.5px 'Inter Variable', system-ui, sans-serif";
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(name).width + 8;
      ctx.fillStyle = 'rgba(10,14,22,0.7)';
      ctx.fillRect(lx + 3, ly - 15, tw, 14);
      ctx.fillStyle = scene.paper ? 'rgba(30,60,110,0.9)' : 'rgba(214,232,255,0.95)';
      ctx.fillText(name, lx + 7, ly - 3);
    }
    if (scene.show.values) {
      const cell = Math.min(grid.width / grid.nx, grid.height / grid.ny) * view.scale;
      const labels = cell >= 22;
      ctx.font = `${Math.max(9, Math.min(12, cell / 3.2))}px 'Inter Variable', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      for (let j = 0; j < grid.ny; j++) {
        for (let i = 0; i < grid.nx; i++) {
          const [px, py] = screen(
            ...inArea(grid, -grid.width / 2 + ((i + 0.5) * grid.width) / grid.nx, -grid.height / 2 + ((j + 0.5) * grid.height) / grid.ny),
          );
          if (labels) {
            const text = Math.round(values[j * grid.nx + i]).toString();
            ctx.strokeStyle = 'rgba(0,0,0,0.65)';
            ctx.strokeText(text, px, py);
            ctx.fillStyle = '#fff';
            ctx.fillText(text, px, py);
          } else {
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.fillRect(px - 1, py - 1, 2, 2);
          }
        }
      }
    }
  }

  // On top of the false colours, or the label of the shell would be buried under them.
  if (scene.shell) drawShell(ctx, scene.shell, screen, scene.paper === true, w, h);

  const aimed = scene.masts.filter((m) => scene.show.aims || m.id === scene.selectedMast);
  for (const mast of aimed) {
    for (const lum of mast.lums) {
      const target = aimPoint(lum.pos, lum.rot, scene.ground);
      if (!target) continue;
      const active = lum.id === scene.selectedLum;
      path([[lum.pos[0], lum.pos[1]], [target[0], target[1]]]);
      ctx.strokeStyle = active ? '#ffd84d' : mast.id === scene.selectedMast ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = active ? 2 : 1;
      ctx.stroke();
      drawCross(ctx, ...screen(target[0], target[1]), active);
    }
  }

  // The picked object gets a bright outline, the same colour as the mark in the 3D picture: a click
  // has to show what it took. A stand and a block are outlined by their footprint, a model by the
  // circle its click uses.
  const outline: [number, number][][] = [];
  const rings: { x: number; y: number; r: number }[] = [];
  const pick = scene.picked;
  if (pick?.kind === 'stand' && pick.index !== undefined && scene.field && scene.stands) {
    const rect = standCorners(scene.field, scene.stands)[pick.index];
    if (rect) outline.push(rect.map(([x, y]) => screen(x, y)));
  }
  if (pick?.kind === 'building' && pick.index !== undefined) {
    const b = scene.buildings?.[pick.index];
    if (b) {
      const cos = Math.cos(b.angle);
      const sin = Math.sin(b.angle);
      outline.push(
        ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as [number, number][]).map(([i, j]) => {
          const [u, v] = [(i * b.w) / 2, (j * b.d) / 2];
          return screen(b.x + u * cos - v * sin, b.y + u * sin + v * cos);
        }),
      );
    }
  }
  if (pick?.kind === 'decor' && pick.id !== undefined) {
    const model = (scene.decor ?? []).find((m) => m.id === pick.id);
    if (model) {
      const [px, py] = screen(model.x, model.y);
      rings.push({ x: px, y: py, r: Math.max(5, Math.max(3, 4 * (model.scale || 1)) * view.scale) });
    }
  }
  if (outline.length || rings.length) {
    for (const pass of [0, 1] as const) {
      ctx.strokeStyle = pass === 0 ? 'rgba(8,12,18,0.75)' : '#ffd166';
      ctx.lineWidth = pass === 0 ? 5 : 2.5;
      ctx.setLineDash([]);
      for (const points of outline) {
        ctx.beginPath();
        points.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.stroke();
      }
      for (const { x, y, r } of rings) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
  }

  // Rings of the groups under the mast markers: a scheme reads as parts, not as seventy equal dots.
  if (scene.groups?.length) {
    for (const pass of [0, 1] as const) {
      for (const group of scene.groups) {
        const active = group.id === scene.selectedGroup;
        // A dark ring first, a coloured one on top: the colour of a group must read on any heat map.
        ctx.beginPath();
        for (const [x, y] of group.points) {
          const [px, py] = screen(x, y);
          ctx.moveTo(px + 14, py);
          ctx.arc(px, py, active ? 14 : 12, 0, 2 * Math.PI);
        }
        ctx.strokeStyle = pass === 0 ? 'rgba(8,12,18,0.65)' : group.color;
        ctx.lineWidth = pass === 0 ? (active ? 5 : 4) : active ? 3 : 2;
        if (pass === 1 && !active) ctx.globalAlpha = 0.85;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  ctx.font = "600 12px 'Inter Variable', system-ui, sans-serif";
  ctx.textBaseline = 'middle';
  // Labels are put where they do not cover each other: two masts standing side by side used to
  // print their tags on top of one another and neither could be read.
  const tags: [number, number, number, number][] = [];
  for (const mast of scene.masts) {
    const [px, py] = screen(mast.x, mast.y);
    const active = mast.id === scene.selectedMast;
    ctx.beginPath();
    ctx.arc(px, py, active ? 10 : 8, 0, 2 * Math.PI);
    ctx.fillStyle = active ? '#ffd84d' : '#e8edf5';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0e1521';
    ctx.stroke();
    // A planted mast carries a small padlock: the point does not move, the floodlights on it do.
    if (mast.fixed) {
      const lx = px + 9;
      const ly = py - 12;
      ctx.strokeStyle = active ? '#ffd84d' : '#cbd6e6';
      ctx.fillStyle = active ? '#ffd84d' : '#cbd6e6';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(lx + 3, ly + 1.5, 2.2, Math.PI, 0);
      ctx.stroke();
      ctx.fillRect(lx - 0.5, ly + 1.5, 7, 5.5);
      ctx.strokeStyle = '#0e1521';
      ctx.lineWidth = 1;
      ctx.strokeRect(lx - 0.5, ly + 1.5, 7, 5.5);
    }
    if (scene.labels === false) continue;
    // In a room the lamps are not masts: they are ceiling luminaires, and the label says so.
    const text = `${scene.room ? 'С' : 'М'}${mast.id + 1} · ${mast.lums.length} шт · ${short(mast.z - scene.ground)} м`;
    const width = ctx.measureText(text).width + 10;
    // Right of the mast first, then left, then above and below: the tag steps aside when taken.
    const spots: [number, number][] = [
      [px > w / 2 ? px - width - 12 : px + 12, py - 10],
      [px > w / 2 ? px + 12 : px - width - 12, py - 10],
      [px - width / 2, py - 30],
      [px - width / 2, py + 10],
    ];
    const clash = ([x, y]: [number, number], pad = 2) =>
      tags.some(([tx, ty, tw, th]) => x - pad < tx + tw && tx < x + width + pad && y - pad < ty + th && ty < y + 20 + pad);
    // The selected mast always keeps its tag; the others give way.
    const spot = active ? spots[0] : spots.find((s) => !clash(s));
    if (!spot) continue;
    const [left, top] = spot;
    tags.push([left, top, width, 20]);
    ctx.fillStyle = 'rgba(10,14,22,0.8)';
    ctx.fillRect(left, top, width, 20);
    ctx.fillStyle = active ? '#ffd84d' : '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(text, left + 5, top + 10);
  }

  if (scene.legend !== false) drawLegend(ctx, w, h, scene.scaleMax, scene.heatGray);
}

function drawCross(ctx: CanvasRenderingContext2D, x: number, y: number, active: boolean) {
  const r = active ? 7 : 5;
  ctx.beginPath();
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r);
  ctx.lineTo(x - r, y + r);
  ctx.lineWidth = active ? 5 : 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.stroke();
  ctx.lineWidth = active ? 2.5 : 1.8;
  ctx.strokeStyle = active ? '#ffd84d' : '#fff';
  ctx.stroke();
}

function drawLegend(ctx: CanvasRenderingContext2D, w: number, h: number, scaleMax: number, gray = false) {
  const barHeight = Math.min(260, h - 60);
  if (barHeight < 80) return;
  const x = w - 46;
  const top = (h - barHeight) / 2;
  ctx.fillStyle = 'rgba(10,14,22,0.82)';
  ctx.fillRect(x - 8, top - 26, 52, barHeight + 38);
  for (let k = 0; k < barHeight; k++) {
    ctx.fillStyle = gray ? grayLevel(1 - k / barHeight) : color(1 - k / barHeight);
    ctx.fillRect(x, top + k, 10, 1.5);
  }
  ctx.fillStyle = '#fff';
  ctx.font = "11px 'Inter Variable', system-ui, sans-serif";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('лк', x, top - 14);
  for (let k = 0; k <= 4; k++) {
    ctx.fillText(formatLux((scaleMax * (4 - k)) / 4).replace(/,0+$/, ''), x + 13, top + (barHeight * k) / 4);
  }
}

/** What a click on the plan lands on: any object of the project, the smallest first. */
export type PlanHit =
  | { kind: 'aim'; lum: number; mast: number }
  | { kind: 'mast'; mast: number }
  | { kind: 'stand'; stand: number }
  | { kind: 'building'; building: number }
  | { kind: 'decor'; decor: string }
  | { kind: 'plane'; plane: string };

/**
 * What is under the cursor: an aim point, a mast, a stand, a building, a 3D model, or a plane.
 * Everything in the object can be picked by a click — the rule the customer asked for — and the
 * order is from the smallest thing to the biggest, so a mast standing on a plane is the mast.
 */
export function hitTest(scene: PlanScene, view: View, w: number, h: number, px: number, py: number): PlanHit | null {
  const near = (p: Vec3 | [number, number], radius: number) => {
    const [x, y] = toScreen(view, w, h, p[0], p[1]);
    return Math.hypot(x - px, y - py) <= radius;
  };
  const aimed = scene.masts.filter((m) => scene.show.aims || m.id === scene.selectedMast);
  const crosses = aimed.flatMap((m) => m.lums).sort((a, b) => Number(b.id === scene.selectedLum) - Number(a.id === scene.selectedLum));
  for (const lum of crosses) {
    const target = aimPoint(lum.pos, lum.rot, scene.ground);
    if (target && near(target, 9)) return { kind: 'aim' as const, lum: lum.id, mast: lum.poleId };
  }
  for (const mast of scene.masts) if (near([mast.x, mast.y], 13)) return { kind: 'mast' as const, mast: mast.id };
  // A click in metres, for the objects that are drawn as areas rather than as marks.
  const [wx, wy] = toWorld(view, w, h, px, py);
  if (scene.stands?.length && scene.field) {
    const frame = pitchFrame(scene.field);
    for (let k = 0; k < scene.stands.length; k++) {
      const [u0, v0, u1, v1] = standRect(frame, scene.stands[k]);
      const [x0, y0] = frame.world(u0, v0);
      const [x1, y1] = frame.world(u1, v1);
      if (wx >= Math.min(x0, x1) && wx <= Math.max(x0, x1) && wy >= Math.min(y0, y1) && wy <= Math.max(y0, y1)) {
        return { kind: 'stand' as const, stand: k };
      }
    }
  }
  for (let k = 0; k < (scene.buildings?.length ?? 0); k++) {
    const b = scene.buildings![k];
    const dx = wx - b.x;
    const dy = wy - b.y;
    const cos = Math.cos(-b.angle);
    const sin = Math.sin(-b.angle);
    if (Math.abs(dx * cos - dy * sin) <= b.w / 2 && Math.abs(dx * sin + dy * cos) <= b.d / 2) {
      return { kind: 'building' as const, building: k };
    }
  }
  for (const model of scene.decor ?? []) {
    // A model is picked by its footprint: a metre per unit of scale around its base point.
    if (Math.hypot(wx - model.x, wy - model.y) <= Math.max(3, 4 * (model.scale || 1))) {
      return { kind: 'decor' as const, decor: model.id };
    }
  }
  const planes = [...(scene.planes ?? [])].reverse();
  for (const { grid } of planes) {
    const dx = wx - grid.center[0];
    const dy = wy - grid.center[1];
    const u = dx * grid.ax[0] + dy * grid.ax[1];
    const v = dx * grid.ay[0] + dy * grid.ay[1];
    if (Math.abs(u) <= grid.width / 2 && Math.abs(v) <= grid.height / 2) return { kind: 'plane' as const, plane: grid.id };
  }
  return null;
}
