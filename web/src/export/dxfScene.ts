/**
 * The scene as an ASCII DXF drawing (AutoCAD R12): the bridge to DIALux and to any CAD.
 *
 * DIALux cannot be handed a project of ours — its `.dlx` is a closed binary that this app only
 * reads. What both sides do understand is DXF: DIALux imports it as the drawing of the scene, so
 * masts, aim points and calculation planes land where they stand here and are measured there.
 * Everything is in metres and on named layers, so a layer can be switched off in CAD.
 */
import { aimPoint } from '../calc/orientation';
import type { Area, Project } from '../model';
import { groundHeight, masts } from '../project/edit';
import { standCorners } from '../render/drawPlan';
import { markingName } from '../render/markings';

/** Layers of the drawing: name, colour (AutoCAD index), what it holds. */
const LAYERS: [string, number][] = [
  ['KONTUR', 7],
  ['MASTY', 1],
  ['SVETILNIKI', 2],
  ['PRICELY', 3],
  ['PLOSKOSTI', 4],
  ['SETKA', 5],
  ['STENY', 6],
  ['TRIBUNA', 8],
];

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** DXF R12 carries no Unicode: Russian names are transliterated so that they read in any CAD. */
export function latin(text: string): string {
  return [...text.toLowerCase()]
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9 ._\-+/()№]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Metres with a dot, as a DXF reader wants them. */
const num = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);

/** The four corners of a rectangle on the plan, anticlockwise. */
export function areaCorners(a: Area): [number, number][] {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => [
    a.center[0] + (a.ax[0] * i * a.width) / 2 + (a.ay[0] * j * a.height) / 2,
    a.center[1] + (a.ax[1] * i * a.width) / 2 + (a.ay[1] * j * a.height) / 2,
  ]);
}

/** Builds the text of a drawing: a handful of entities, each a group of DXF code/value pairs. */
class Drawing {
  /** Entities, written after the header and the tables. */
  private body: string[] = [];

  private static push(target: string[], code: number, value: string | number) {
    target.push(String(code), typeof value === 'number' ? num(value) : value);
  }

  private pair(code: number, value: string | number) {
    Drawing.push(this.body, code, value);
  }

  line(layer: string, x1: number, y1: number, x2: number, y2: number) {
    this.pair(0, 'LINE');
    this.pair(8, layer);
    this.pair(10, x1);
    this.pair(20, y1);
    this.pair(30, 0);
    this.pair(11, x2);
    this.pair(21, y2);
    this.pair(31, 0);
  }

  /** A closed rectangle, one line per side. */
  rect(layer: string, corners: [number, number][]) {
    for (let k = 0; k < corners.length; k++) {
      const [x1, y1] = corners[k];
      const [x2, y2] = corners[(k + 1) % corners.length];
      this.line(layer, x1, y1, x2, y2);
    }
  }

  circle(layer: string, x: number, y: number, z: number, r: number) {
    this.pair(0, 'CIRCLE');
    this.pair(8, layer);
    this.pair(10, x);
    this.pair(20, y);
    this.pair(30, z);
    this.pair(40, r);
  }

  point(layer: string, x: number, y: number, z: number) {
    this.pair(0, 'POINT');
    this.pair(8, layer);
    this.pair(10, x);
    this.pair(20, y);
    this.pair(30, z);
  }

  text(layer: string, x: number, y: number, height: number, value: string, rotation = 0) {
    this.pair(0, 'TEXT');
    this.pair(8, layer);
    this.pair(10, x);
    this.pair(20, y);
    this.pair(30, 0);
    this.pair(40, height);
    this.pair(1, value.slice(0, 250) || '-');
    this.pair(50, rotation);
  }

  /** The drawing as text: header with the extent, the layers, then everything drawn. */
  finish(box: [number, number, number, number]): string {
    const [x0, y0, x1, y1] = box;
    const out: string[] = [];
    const p = (code: number, value: string | number) => Drawing.push(out, code, value);

    p(0, 'SECTION');
    p(2, 'HEADER');
    p(9, '$ACADVER');
    p(1, 'AC1009');
    p(9, '$INSBASE');
    p(10, 0);
    p(20, 0);
    p(30, 0);
    p(9, '$EXTMIN');
    p(10, x0);
    p(20, y0);
    p(30, 0);
    p(9, '$EXTMAX');
    p(10, x1);
    p(20, y1);
    p(30, 40);
    p(9, '$MEASUREMENT');
    p(70, 1);
    p(0, 'ENDSEC');

    p(0, 'SECTION');
    p(2, 'TABLES');
    p(0, 'TABLE');
    p(2, 'LAYER');
    p(70, LAYERS.length);
    for (const [name, color] of LAYERS) {
      p(0, 'LAYER');
      p(2, name);
      p(70, 0);
      p(62, color);
      p(6, 'CONTINUOUS');
    }
    p(0, 'ENDTAB');
    p(0, 'ENDSEC');

    p(0, 'SECTION');
    p(2, 'ENTITIES');
    out.push(...this.body);
    p(0, 'ENDSEC');
    p(0, 'EOF');
    return `${out.join('\n')}\n`;
  }
}

export interface DxfOptions {
  /** Height of the text on the drawing, m; grows with the object so that plans stay readable. */
  textHeight?: number;
}

/**
 * Writes the object, its masts with their lamps and aim points, and every calculation plane.
 * Each measurement is written as text next to what it describes: DIALux, like AutoCAD, shows
 * those texts, so the drawing explains itself after the import.
 */
export function sceneToDxf(project: Project, options: DxfOptions = {}): string {
  const ground = groundHeight(project);
  const poles = masts(project);
  const span = project.field ? Math.max(project.field.width, project.field.height) : 100;
  const h = options.textHeight ?? Math.max(0.4, Math.round((span / 60) * 10) / 10);
  const d = new Drawing();

  const xs: number[] = [];
  const ys: number[] = [];
  const remember = ([x, y]: [number, number]) => {
    xs.push(x);
    ys.push(y);
  };

  if (project.field) {
    const corners = areaCorners(project.field);
    corners.forEach(remember);
    d.rect('KONTUR', corners);
    const game = markingName(project.marking ?? project.sport ?? '');
    d.text('KONTUR', corners[3][0] + h, corners[3][1] + h, h, `PLOSHCHADKA ${latin(game)}`.trim());
  }

  if (project.room) {
    const half: [number, number] = project.room.center ?? [0, 0];
    const corners: [number, number][] = [
      [half[0] - project.room.length / 2, half[1] - project.room.width / 2],
      [half[0] + project.room.length / 2, half[1] - project.room.width / 2],
      [half[0] + project.room.length / 2, half[1] + project.room.width / 2],
      [half[0] - project.room.length / 2, half[1] + project.room.width / 2],
    ];
    corners.forEach(remember);
    d.rect('STENY', corners);
    d.text('STENY', corners[3][0] + h, corners[3][1] + h, h, `POMESHCHENIE ${num(project.room.length)} x ${num(project.room.width)} x ${num(project.room.height)} m`);
  }

  if (project.field && project.stands?.length) {
    for (const corners of standCorners(project.field, project.stands)) {
      corners.forEach(remember);
      d.rect('TRIBUNA', corners);
    }
  }

  poles.forEach((mast, k) => {
    remember([mast.x, mast.y]);
    d.circle('MASTY', mast.x, mast.y, ground, 0.3);
    d.text('MASTY', mast.x + 0.4, mast.y + 0.4, h, `M${k + 1} h=${num(mast.z - ground)}`);
    for (const lum of mast.lums) {
      d.circle('SVETILNIKI', lum.pos[0], lum.pos[1], lum.pos[2], 0.15);
      const type = project.types.find((t) => t.id === lum.typeId);
      const target = aimPoint(lum.pos, lum.rot, ground);
      if (target) {
        remember([target[0], target[1]]);
        d.line('PRICELY', lum.pos[0], lum.pos[1], target[0], target[1]);
        d.circle('PRICELY', target[0], target[1], ground, 0.2);
      }
      if (type) {
        d.text('SVETILNIKI', lum.pos[0] + 0.3, lum.pos[1] + 0.3, h * 0.75, latin(`${type.name} ${Math.round(lum.power)} W`));
      }
    }
  });

  project.grids.forEach((grid, k) => {
    const corners = areaCorners(grid);
    corners.forEach(remember);
    d.rect('PLOSKOSTI', corners);
    d.text(
      'PLOSKOSTI',
      corners[3][0] + h,
      corners[3][1] + h,
      h,
      // The name of the plane may be Russian: only it goes through the transliteration.
      `PLOSKOST ${k + 1}: ${latin(grid.name)}${grid.marking ? ` (${latin(markingName(grid.marking))})` : ''} ${num(grid.width)} x ${num(grid.height)} m, h=${num(grid.center[2] - ground)}`,
    );
    // The sample points: the same lattice the report tabulates, so a reader can pick a point in CAD.
    const points = grid.nx * grid.ny;
    if (points <= 400) {
      for (let j = 0; j < grid.ny; j++) {
        for (let i = 0; i < grid.nx; i++) {
          const u = -grid.width / 2 + ((i + 0.5) * grid.width) / grid.nx;
          const v = -grid.height / 2 + ((j + 0.5) * grid.height) / grid.ny;
          const x = grid.center[0] + grid.ax[0] * u + grid.ay[0] * v;
          const y = grid.center[1] + grid.ax[1] * u + grid.ay[1] * v;
          d.point('SETKA', x, y, grid.center[2]);
        }
      }
    }
  });

  const pad = 5;
  const box: [number, number, number, number] = xs.length
    ? [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad]
    : [-pad, -pad, pad, pad];
  return d.finish(box);
}
