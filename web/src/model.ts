export type Vec3 = [number, number, number];
/** Rows are the luminaire's local X (C0), Y (C90) and Z axes expressed in world coordinates. */
export type Mat3 = [Vec3, Vec3, Vec3];

export interface Photometry {
  /** C-plane angles, degrees, ascending from 0. */
  c: number[];
  /** Gamma angles, degrees, ascending from 0. */
  g: number[];
  /** Intensity in cd/klm, indexed [c][g]. */
  i: number[][];
}

export interface LumType {
  id: string;
  name: string;
  photometry: Photometry;
  flux: number;
  power: number;
  /** Luminous area in metres. */
  lumArea: [number, number];
  /** Distance from the mounting point to the photometric centre along the aiming axis, m. */
  offset: number;
  source: 'dlx' | 'ies' | 'ldt';
}

export interface Luminaire {
  id: number;
  poleId: number;
  typeId: string;
  pos: Vec3;
  rot: Mat3;
  flux: number;
  power: number;
  factor: number;
  /**
   * Share of the flux this lamp keeps when the mains fail (0…1), see calc/emergency. Absent means
   * the project-wide `emergencyShare` applies; 0 means the lamp stays dark in an emergency.
   */
  emergency?: number;
  /** Id of the group this lamp belongs to (see `LumGroup`); absent means it stands on its own. */
  group?: string;
  /**
   * Id of the calculation plane this lamp belongs to (see `Grid`). A mast of a pitch is bound to the
   * plane it lights: moving, turning or resizing that plane carries its masts, their mounting points
   * and their aims with it. Absent means the lamp stays where it is, whatever happens to the planes.
   */
  plane?: string;
  /**
   * The mast is planted: its mounting point no longer moves, by mouse or by a number in the panel.
   * The floodlights on it are still aimed, spread and mirrored — the pole stands where the drawing
   * put it, and only the light moves. Absent means the mast can be dragged as usual.
   */
  fixed?: boolean;
  /**
   * The aim was set by the program and may be recalculated when the scheme changes: a new mast takes
   * its share of the pitch, so the old masts must give way. `false` means the user aimed this lamp by
   * hand and nothing touches it.
   */
  auto?: boolean;
}

/** A named set of luminaires: a scheme is built and tuned group by group, not lamp by lamp. */
export interface LumGroup {
  id: string;
  name: string;
}

export interface Area {
  name: string;
  center: Vec3;
  ax: Vec3;
  ay: Vec3;
  width: number;
  height: number;
}

export interface Grid extends Area {
  id: string;
  nx: number;
  ny: number;
  /**
   * Where the nodes of the grid sit. EN 12193 §3.3 defines a sports grid by its four corner points,
   * so the pitch grid is measured on its edges (`nodes`); EN 12464-1 divides a room into rectangles
   * and measures their centres, and DIALux saves its own grids the same way (`cells`, the default).
   */
  metric?: 'nodes' | 'cells';
  /**
   * The underlay of this plane: which game is drawn on it (see `render/markings`). Absent means
   * «as the object»: the plane carries the markings of the site. A hall can hold a volleyball court
   * on one plane and the handball lines of the whole floor on another, and each says so.
   */
  marking?: string;
  /** Values calculated and stored by DIALux, row-major (x fastest). */
  saved?: number[];
}

export type Side = 'north' | 'south' | 'east' | 'west';

/**
 * A grandstand in pitch coordinates: north/south run along the touchlines (+v/−v), east/west
 * behind the goals (+u/−u), where u is the pitch's long axis.
 */
export interface Stand {
  side: Side;
  /** From the pitch line to the first row, m. */
  distance: number;
  /** Along the line, m. */
  length: number;
  rows: number;
  /** Depth and rise of one row, m. */
  rowDepth: number;
  rise: number;
  /** Height of the first row, m. */
  front: number;
  /** Underside of the canopy above the ground, m; absent without a canopy. */
  roof?: number;
}

/** A solid on the pitch frame: a box standing on the ground, in world metres. */
/** A requirement the user typed in: target lux, uniformity and glare. */
export interface CustomNorm {
  /** Average horizontal illuminance, lx. */
  avg: number;
  /** Emin/Eavg. */
  u2?: number;
  /** Emin/Emax. */
  u1?: number;
  /** Highest glare rating. */
  gr?: number;
  /** Average on the vertical planes, if they are to be checked too. */
  evAvg?: number;
}

export interface Building {
  x: number;
  y: number;
  /** Rotation of the box about the vertical, radians. */
  angle: number;
  /** Along the box's own axes, m. */
  w: number;
  d: number;
  /** Height above the ground, m; 0 or less means it casts no shadow. */
  h: number;
}

/** A room to light: a box with reflective surfaces and a working plane. */
export type RoofKind = 'flat' | 'shed' | 'gable' | 'hip' | 'vault';

/**
 * The roof over a room. `height` of the room is the wall top (the eaves), and the roof rises above
 * it by `rise` at the ridge.
 */
export interface Roof {
  kind: RoofKind;
  /** Ridge rise above the walls, m; 0 or a flat roof means a plain ceiling. */
  rise: number;
  /** Where the ridge runs: along the length of the room (x) or across it (y). */
  ridge?: 'x' | 'y';
}

export interface Room {
  length: number;
  /** Along Y. */
  width: number;
  height: number;
  /** Reflectances of the enclosing surfaces, 0…1. */
  ceiling: number;
  walls: number;
  floor: number;
  /** Height of the working plane above the floor, m. */
  plane: number;
  /** What the room is for, from calc/standards (office, classroom, hall…). */
  kind?: string;
  /** Centre of the room in plan, m; the origin when not given. */
  center?: [number, number];
  /** No ceiling: the light leaves upwards, as from a courtyard open to the sky. */
  open?: boolean;
  /** Share of the wall area taken by windows, 0…1; glass sends the light outside. */
  glazing?: number;
  /** Pitch of the ceiling above the walls; without it the room is a plain box. */
  roof?: Roof;
}

/** A closed enclosure found in the drawing: an air dome, a tent, a hall. */
export interface Shell {
  name: string;
  /** Centre in plan, m. */
  center: [number, number];
  /** Plan size at the widest point, m. */
  length: number;
  width: number;
  /** Height above the ground, m. */
  height: number;
  /** Level of the floor of the enclosure, m. */
  ground: number;
  /** Footprint at each height, relative to the widest one (1 = the full plan). */
  profile: { t: number; a: number; b: number }[];
  /** How the top is closed: open to the sky, a flat roof, or a dome/tent. */
  roof?: 'open' | 'flat' | 'dome';
  /** Share of the wall area taken by windows or translucent panels, 0…1. */
  glazing?: number;
  /** Reflectances of the roof, the walls and the floor. */
  ceiling: number;
  walls: number;
  floor: number;
}

/** A ready-made 3D model standing in the scene: a grandstand, a floodlight tower, a video screen. */
export interface Decor {
  id: string;
  /** Key of the file in the browser's model store (see render3d/modelStore). */
  key: string;
  /** File name, for the panel and the report. */
  name: string;
  /** Position in plan, m. */
  x: number;
  y: number;
  /** Level of the model's base above the ground, m. */
  level?: number;
  /** Turn about the vertical, degrees from +X towards +Y. */
  angle: number;
  /** Overall scale: 1 means the model is in metres, as glTF promises. */
  scale: number;
  /** Licence as the source states it: «CC0», «CC BY 4.0», «файл пользователя». */
  licence?: string;
  /** The credit line that has to travel with the model, verbatim. */
  credit?: string;
}

export interface Project {
  format: 'dlx-web/1';
  name: string;
  source: string;
  savedAt?: string;
  maintenance: number;
  types: LumType[];
  lums: Luminaire[];
  grids: Grid[];
  field?: Area;
  warnings: string[];
  stands?: Stand[];
  /** Lighting requirement the project is checked against (see calc/standards). */
  standard?: string;
  /** The figures of the requirement, when `standard` is `custom`. */
  custom?: CustomNorm;
  /** Lines of an imported drawing, x1 y1 x2 y2 in world metres. */
  underlay?: number[];
  /** Solids found in the drawing: buildings and other blocks that shade the pitch. */
  buildings?: Building[];
  /** Set when the object is a room rather than a pitch: it is lit from the ceiling. */
  room?: Room;
  /** A tent or dome imported from the drawing: it holds the light in, like a room does. */
  shell?: Shell;
  /** Sport from calc/sports, for the name of the object and the usual sizes. */
  sport?: string;
  /**
   * The underlay of the plan and of the 3D ground (see render/markings): a football pitch, a
   * basketball court, a rink and so on. Absent means the sport decides, and without a sport the
   * underlay is a football pitch.
   */
  marking?: string;
  /** What the ground is made of (see render3d/surfaces): grass, tartan, ice, parquet, asphalt, concrete. */
  surface?: 'grass' | 'tartan' | 'ice' | 'parquet' | 'asphalt' | 'concrete';
  /**
   * Забор по периметру: высота и отступ от кромки поля, м. На расчёт не влияет — он стоит на земле
   * и не заслоняет поле; нужен, чтобы объект выглядел так, как его построят, и чтобы заказчик видел
   * ограждение на плане и в 3D.
   */
  fence?: { height: number; distance: number };
  /** Ready-made 3D models standing on the site: decoration, not a part of the calculation. */
  decor?: Decor[];
  /** Groups of luminaires: their names, in the order the panel lists them. */
  groups?: LumGroup[];
  /** Hours the light burns in a year, for the energy estimate; see calc/energy. */
  hoursPerYear?: number;
  /** Price of a kilowatt-hour, for the yearly bill; the currency is the user's. */
  tariff?: number;
  /**
   * Share of the flux every lamp keeps in an emergency (0…1); 0 or absent means the project has no
   * emergency lighting. A single lamp can override it with its own `emergency`.
   */
  emergencyShare?: number;
  /**
   * Titles of the report: the object, the client and the performer. They belong to the project — not
   * to the browser — so that a file carries them and the next project does not inherit them.
   */
  titles?: { object?: string; client?: string; author?: string };
}
