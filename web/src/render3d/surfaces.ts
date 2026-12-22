/**
 * Surfaces of the site: what the ground is made of, and the tiles that show it.
 *
 * The tiles are real PNG files in public/textures (drawn by web/scripts/textures.mjs, CC0), so the
 * same texture can be used elsewhere and the program does not have to ship a look-alike. They load in
 * the background: the ground is painted with flat colours first, then repainted with the tile once it
 * arrives, which keeps the first frame instant and the code free of async loading.
 */
import { pitchMarkings } from '../render/markings';

export type SurfaceKind = 'grass' | 'tartan' | 'ice' | 'parquet' | 'asphalt' | 'concrete';

export interface Surface {
  id: SurfaceKind;
  name: string;
  /** Where it is found. */
  what: string;
  /** Side of one tile on the ground, m. */
  metres: number;
  /** Colour used before the tile arrives, and behind its transparent parts. */
  base: string;
  /** Lines drawn on it, if any. */
  line: string;
}

export const SURFACES: Surface[] = [
  { id: 'grass', name: 'Газон', what: 'футбол, регби, тренировочные поля', metres: 12, base: '#377d30', line: '#f2f6ee' },
  { id: 'tartan', name: 'Тартан', what: 'легкоатлетические дорожки', metres: 8, base: '#a4493a', line: '#f6efe6' },
  { id: 'ice', name: 'Лёд', what: 'хоккей, кёрлинг, коньки', metres: 16, base: '#e3eef7', line: '#c8453a' },
  { id: 'parquet', name: 'Паркет', what: 'залы: баскетбол, волейбол, гандбол', metres: 6, base: '#b3854c', line: '#f4f1e8' },
  { id: 'asphalt', name: 'Асфальт', what: 'площадки, проезды, стоянки', metres: 10, base: '#3b3f45', line: '#e8ecef' },
  { id: 'concrete', name: 'Бетон', what: 'трибуны, основания мачт', metres: 8, base: '#9a9ea4', line: '#e8ecef' },
];

export const surfaceOf = (id?: string): Surface => SURFACES.find((s) => s.id === id) ?? SURFACES[0];
export const isSurface = (id?: string): id is SurfaceKind => SURFACES.some((s) => s.id === id);

const tiles = new Map<SurfaceKind, HTMLImageElement>();
const waiting = new Set<() => void>();
let started = false;

/** Loads every tile once; the callback fires when the set is ready (or has failed, quietly). */
export function whenSurfacesReady(callback: () => void) {
  if (tiles.size >= SURFACES.length) return callback();
  waiting.add(callback);
  if (started) return;
  started = true;
  let left = SURFACES.length;
  const done = () => {
    if (--left > 0) return;
    for (const cb of waiting) cb();
    waiting.clear();
  };
  for (const surface of SURFACES) {
    const image = new Image();
    image.onload = () => {
      tiles.set(surface.id, image);
      done();
    };
    image.onerror = () => done();
    image.src = new URL(`textures/${surface.id}.png`, document.baseURI).href;
  }
}

export const surfaceTile = (id: SurfaceKind) => tiles.get(id);

/** A repeating pattern in ground metres, or null while the tile is still loading. */
export function surfacePattern(ctx: CanvasRenderingContext2D, id: SurfaceKind, metres: number): CanvasPattern | null {
  const image = tiles.get(id);
  if (!image) return null;
  const pattern = ctx.createPattern(image, 'repeat');
  if (!pattern) return null;
  const s = metres / image.naturalWidth;
  pattern.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
  return pattern;
}

type Ctx = CanvasRenderingContext2D;

/** Rink of a hockey game: rounded boards, red centre line, blue lines, face-off circles. */
function paintRink(ctx: Ctx, length: number, width: number, line: string) {
  const r = Math.min(8.5, width / 2);
  const round = (x: number, y: number, w: number, h: number, radius: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
  };
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.3;
  round(-length / 2, -width / 2, length, width, r);
  ctx.stroke();
  ctx.strokeStyle = '#c8453a';
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  ctx.moveTo(0, -width / 2);
  ctx.lineTo(0, width / 2);
  ctx.stroke();
  ctx.strokeStyle = '#2f6fb3';
  for (const x of [-8.8, 8.8]) {
    ctx.beginPath();
    ctx.moveTo(x, -width / 2);
    ctx.lineTo(x, width / 2);
    ctx.stroke();
  }
  ctx.strokeStyle = '#c8453a';
  ctx.lineWidth = 0.12;
  for (const x of [-(length / 2 - 4), length / 2 - 4]) {
    ctx.beginPath();
    ctx.moveTo(x, -width / 2);
    ctx.lineTo(x, width / 2);
    ctx.stroke();
  }
  // Five face-off circles, as the rule book draws them.
  ctx.lineWidth = 0.1;
  ctx.strokeStyle = '#2f6fb3';
  const circles: [number, number, number][] = [
    [0, 0, 4.5],
    [-(length / 2 - 11), -6.5, 4.5],
    [-(length / 2 - 11), 6.5, 4.5],
    [length / 2 - 11, -6.5, 4.5],
    [length / 2 - 11, 6.5, 4.5],
  ];
  for (const [x, y, radius] of circles) {
    ctx.beginPath();
    ctx.arc(x, y, Math.min(radius, width / 2 - 1), 0, 2 * Math.PI);
    ctx.stroke();
  }
  // Goal creases: a half disc of 1,83 m from the goal line inwards, as the rule book draws it.
  ctx.fillStyle = 'rgba(47, 111, 179, 0.35)';
  for (const sign of [-1, 1]) {
    const x = sign * (length / 2 - 4);
    ctx.beginPath();
    if (sign > 0) ctx.arc(x, 0, 1.83, Math.PI / 2, (3 * Math.PI) / 2, false);
    else ctx.arc(x, 0, 1.83, -Math.PI / 2, Math.PI / 2, false);
    ctx.closePath();
    ctx.fill();
  }
}

/** The shape of a 400 m lap: two straights and two semicircles, at a given radius. */
function lapPath(ctx: Ctx, straight: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(-straight, -radius);
  ctx.lineTo(straight, -radius);
  ctx.arc(straight, 0, radius, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(-straight, radius);
  ctx.arc(-straight, 0, radius, Math.PI / 2, (3 * Math.PI) / 2, false);
  ctx.closePath();
}

/**
 * A 400 m track: the tartan ring itself, nine lane boundaries and the finish line. The ring is
 * filled between the inner and outer boundaries, so the corners outside the track stay grass instead
 * of turning red.
 */
function paintTrack(ctx: Ctx, length: number, width: number, line: string, pattern?: CanvasPattern | null) {
  const lanes = 8;
  const lane = 1.22;
  const outer = width / 2;
  const inner = outer - lanes * lane;
  // A tartan court that is not an oval (a tennis court, say) has no ring to paint.
  if (inner < 1) return;
  const straight = Math.max(0, (length - 2 * outer) / 2);
  // Everything outside the lap is grass, not tartan: the track is a ring in a field.
  ctx.fillStyle = '#2f5b28';
  ctx.beginPath();
  ctx.rect(-length, -width * 2, 2 * length, 4 * width);
  lapPath(ctx, straight, outer);
  ctx.fill('evenodd');
  // The ring: outer boundary minus the infield.
  lapPath(ctx, straight, outer);
  lapPath(ctx, straight, inner);
  ctx.fillStyle = pattern ?? '#a4493a';
  ctx.fill('evenodd');
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.09;
  for (let k = 0; k <= lanes; k++) {
    lapPath(ctx, straight, inner + k * lane);
    ctx.stroke();
  }
  // Start and finish across every lane.
  ctx.lineWidth = 0.1;
  for (const x of [0, -straight]) {
    ctx.beginPath();
    ctx.moveTo(x, -inner);
    ctx.lineTo(x, -outer);
    ctx.stroke();
  }
  // The infield stays grass.
  ctx.fillStyle = '#377d30';
  lapPath(ctx, straight, inner - 0.05);
  ctx.fill();
}

/**
 * A tennis court: the doubles court with its baselines, the singles sidelines, the service lines and
 * the centre service line, all in the proportions of the ITF court (23,77 × 10,97 m, service line
 * 6,40 m from the net, singles court 8,23 m wide). The lines are laid out on the lit area, so a
 * court painted on a wider area still reads as a court.
 */
function paintTennis(ctx: Ctx, length: number, width: number, line: string) {
  const halfLength = Math.min(length / 2, 23.77 / 2);
  const halfDoubles = Math.min(width / 2, 10.97 / 2);
  const halfSingles = (halfDoubles * 8.23) / 10.97;
  const service = (halfLength * 6.4) / 11.885;
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.05;
  // Doubles court and baselines.
  ctx.strokeRect(-halfLength, -halfDoubles, 2 * halfLength, 2 * halfDoubles);
  // Singles sidelines.
  for (const y of [-halfSingles, halfSingles]) {
    ctx.beginPath();
    ctx.moveTo(-halfLength, y);
    ctx.lineTo(halfLength, y);
    ctx.stroke();
  }
  // Service lines either side of the net and the centre service line between them.
  for (const x of [-service, service]) {
    ctx.beginPath();
    ctx.moveTo(x, -halfSingles);
    ctx.lineTo(x, halfSingles);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-service, 0);
  ctx.lineTo(service, 0);
  ctx.stroke();
  // The net: a dashed line across the doubles court, with a post on each side.
  ctx.setLineDash([0.3, 0.2]);
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.moveTo(0, -halfDoubles - 0.9);
  ctx.lineTo(0, halfDoubles + 0.9);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = line;
  for (const y of [-halfDoubles - 0.9, halfDoubles + 0.9]) {
    ctx.beginPath();
    ctx.arc(0, y, 0.06, 0, 2 * Math.PI);
    ctx.fill();
  }
}

/** A hall: boundary, centre line and circle, and the keys of a basketball court when it fits. */
function paintHall(ctx: Ctx, length: number, width: number, line: string, sport?: string) {
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.05;
  ctx.strokeRect(-length / 2, -width / 2, length, width);
  ctx.beginPath();
  ctx.moveTo(0, -width / 2);
  ctx.lineTo(0, width / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, Math.min(1.8, width / 4), 0, 2 * Math.PI);
  ctx.stroke();
  if (sport === 'basketball' && length > 24) {
    const keyDepth = 5.8;
    const keyWidth = 4.9;
    for (const sign of [-1, 1]) {
      const x = sign * (length / 2);
      ctx.strokeRect(sign > 0 ? x - keyDepth : x, -keyWidth / 2, keyDepth, keyWidth);
      // Three-point arc: 6.75 m from the basket, cut by the straight lines at the sides.
      ctx.beginPath();
      ctx.arc(x - sign * 1.575, 0, 6.75, sign > 0 ? Math.PI / 2 : -Math.PI / 2, sign > 0 ? (3 * Math.PI) / 2 : Math.PI / 2, false);
      ctx.stroke();
    }
  }
}

/** Lines that belong to the surface, drawn in metres on the field's own axes. */
export function paintSurfaceLines(
  ctx: Ctx,
  surface: SurfaceKind,
  length: number,
  width: number,
  sport?: string,
  pattern?: CanvasPattern | null,
) {
  const line = surfaceOf(surface).line;
  if (surface === 'grass') {
    ctx.strokeStyle = line;
    ctx.fillStyle = line;
    ctx.lineWidth = length >= 60 ? 0.2 : 0.12;
    for (const s of pitchMarkings(length, width)) {
      ctx.beginPath();
      if (s.kind === 'dot') {
        ctx.arc(s.x, s.y, length >= 60 ? 0.22 : 0.12, 0, 2 * Math.PI);
        ctx.fill();
        continue;
      }
      if (s.kind === 'arc') ctx.arc(s.x, s.y, s.r, s.from, s.to);
      else {
        s.points.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (s.close) ctx.closePath();
      }
      ctx.stroke();
    }
    return;
  }
  if (surface === 'tartan') {
    if (sport === 'tennis' || length < 60) return paintTennis(ctx, length, width, line);
    return paintTrack(ctx, length, width, line, pattern);
  }
  if (surface === 'ice') return paintRink(ctx, length, width, line);
  if (surface === 'parquet') return paintHall(ctx, length, width, line, sport);
  // Asphalt and concrete are left plain: the boundary of the lit area is drawn by the plan, not here.
}
