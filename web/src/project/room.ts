/** Rooms and luminaires hung from their ceilings. */
import type { Area, Grid, LumType, Luminaire, Project, Room } from '../model';
import { rotationFrom } from '../calc/orientation';
import { roofHeightLocal, roofLabel } from '../calc/roof';
import { DEFAULT_ROOM } from '../calc/indoor';
import { gridSize } from './edit';

export const ROOM_AREA_NAME = 'Помещение';

/** The floor rectangle of the room, centred on the origin at z = 0. */
export function roomArea(room: Room): Area {
  return {
    name: ROOM_AREA_NAME,
    center: [0, 0, 0],
    ax: [1, 0, 0],
    ay: [0, 1, 0],
    width: room.length,
    height: room.width,
  };
}

/** The working plane: the same rectangle lifted to the height the norm is written for. */
export function roomGrid(room: Room): Grid {
  const [nx, ny] = gridSize(room.length, room.width);
  // EN 12464-1 measures the centres of the rectangles the room is divided into, not their corners.
  return { ...roomArea(room), id: 'g0', name: 'Рабочая плоскость (РП)', center: [0, 0, room.plane], nx, ny, metric: 'cells' };
}

/** An empty room with its working plane and nothing else. */
export function roomProject(room: Room, types: LumType[], name = 'Новое помещение'): Project {
  return {
    format: 'dlx-web/1',
    name,
    source: '',
    maintenance: 0.8,
    types,
    lums: [],
    grids: [roomGrid(room)],
    field: roomArea(room),
    warnings: [],
    room,
    // A room starts as an office: the usual 300 lx and UGR 19, to be changed in the panel.
    standard: 'in-office',
  };
}

/** Swaps the lit rectangle for the room's floor and moves the grid onto its working plane. */
export function withRoom(project: Project, room: Room): Project {
  return { ...project, room, field: roomArea(room), grids: [roomGrid(room)], stands: [], buildings: [] };
}

/** Rebuilds the grid after the room changed, keeping the luminaires where they are. */
export const resizedRoom = (project: Project, room: Room, keepLums = true): Project => ({
  ...project,
  room,
  field: roomArea(room),
  grids: [roomGrid(room)],
  lums: keepLums ? project.lums : [],
});

export interface Placement {
  cols: number;
  rows: number;
  /** Mounting height above the floor, m. */
  height: number;
  type: LumType;
  /** 0 = straight down (the usual), larger tips the beam towards a wall. */
  tilt?: number;
  azimuth?: number;
  /** Hang each luminaire under the ceiling of its own point, following the slope of the roof. */
  follow?: boolean;
}

/**
 * Puts `cols × rows` luminaires evenly over the ceiling, each one its own point: a room is lit by
 * rows of downlights, not by masts. Returns the project with the old luminaires replaced.
 */
export function placeLuminaires(project: Project, room: Room, place: Placement): Project {
  const { cols, rows, height, type } = place;
  const cols_ = Math.max(1, Math.round(cols));
  const rows_ = Math.max(1, Math.round(rows));
  // A pitched roof is higher in the middle: with «по скату» every lamp keeps 10 cm under it.
  const topAt = (x: number, y: number) => {
    const ceiling = roofHeightLocal(room, x, y);
    if (place.follow) return Math.max(0.5, ceiling - 0.1);
    return Math.max(0.5, Math.min(height, ceiling));
  };
  const rot = rotationFrom({ azimuth: place.azimuth ?? 0, tilt: place.tilt ?? 0, spin: 0 });
  const nextId = project.lums.reduce((m, l) => Math.max(m, l.id), -1) + 1;
  const lums: Luminaire[] = [];
  for (let j = 0; j < rows_; j++) {
    const y = -room.width / 2 + (room.width * (j + 0.5)) / rows_;
    for (let i = 0; i < cols_; i++) {
      const x = -room.length / 2 + (room.length * (i + 0.5)) / cols_;
      const id = nextId + lums.length;
      lums.push({
        id,
        poleId: id,
        typeId: type.id,
        pos: [x, y, topAt(x, y)],
        rot,
        flux: type.flux,
        power: type.power,
        factor: 1,
      });
    }
  }
  return {
    ...project,
    types: project.types.some((t) => t.id === type.id) ? project.types : [...project.types, type],
    lums,
  };
}

/** How many luminaires fit in rows over the room at a sensible spacing for its height. */
export function usualPlacement(room: Room, type: LumType): Placement {
  const spacing = Math.max(1.5, (room.height - room.plane) * 1.2);
  return {
    cols: Math.max(1, Math.round(room.length / spacing)),
    rows: Math.max(1, Math.round(room.width / spacing)),
    height: Math.max(room.plane + 0.5, room.height - 0.1),
    type,
    tilt: 0,
  };
}

export const roomLabel = (room: Room) =>
  `${room.length} × ${room.width} × ${room.height} м${room.roof && room.roof.kind !== 'flat' ? ` · ${roofLabel(room)}` : ''} · РП ${room.plane} м`;
export { DEFAULT_ROOM };
