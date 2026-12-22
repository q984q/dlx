import type { Luminaire, Mast, Project } from './project';

/** Отражение относительно центра поля: знак по x и по y. */
export type Mirror = readonly [1 | -1, 1 | -1];

const MIRRORS: Mirror[] = [
  [-1, 1],
  [1, -1],
  [-1, -1],
];

const TOLERANCE = 0.6;

const reflect = (p: Project, x: number, y: number, m: Mirror): [number, number] => [
  p.pitch.cx + (x - p.pitch.cx) * m[0],
  p.pitch.cy + (y - p.pitch.cy) * m[1],
];

export interface MastTwin {
  mast: Mast;
  mirror: Mirror;
}

/** Мачты, зеркальные данной относительно осей поля. */
export function mastTwins(p: Project, mast: Mast): MastTwin[] {
  const out: MastTwin[] = [];
  for (const mirror of MIRRORS) {
    const [x, y] = reflect(p, mast.x, mast.y, mirror);
    const twin = p.masts.find((q) => Math.hypot(q.x - x, q.y - y) < TOLERANCE && Math.abs(q.h - mast.h) < TOLERANCE);
    if (twin && twin.id !== mast.id && !out.some((t) => t.mast.id === twin.id)) out.push({ mast: twin, mirror });
  }
  return out;
}

export interface LampMove {
  id: string;
  mirror: Mirror;
}

/** Выбранные прожекторы вместе с зеркальными: каждый встречается один раз. */
export function withTwins(p: Project, ids: readonly string[]): LampMove[] {
  const own = new Set(ids);
  const used = new Set(ids);
  const out: LampMove[] = ids.map((id) => ({ id, mirror: [1, 1] as const }));
  const byId = new Map(p.luminaires.map((l) => [l.id, l]));
  for (const id of ids) {
    const lamp = byId.get(id);
    if (!lamp) continue;
    for (const mirror of MIRRORS) {
      const twin = lampTwin(p, lamp, mirror, used);
      if (!twin || own.has(twin.id)) continue;
      used.add(twin.id);
      out.push({ id: twin.id, mirror });
    }
  }
  return out;
}

function lampTwin(p: Project, lamp: Luminaire, mirror: Mirror, used: Set<string>): Luminaire | undefined {
  const [px, py] = reflect(p, lamp.pos[0], lamp.pos[1], mirror);
  const [ax, ay] = reflect(p, lamp.aim[0], lamp.aim[1], mirror);
  return p.luminaires.find(
    (l) =>
      !used.has(l.id) &&
      l.typeId === lamp.typeId &&
      Math.hypot(l.pos[0] - px, l.pos[1] - py) < TOLERANCE &&
      Math.hypot(l.aim[0] - ax, l.aim[1] - ay) < TOLERANCE &&
      Math.abs(l.pos[2] - lamp.pos[2]) < TOLERANCE,
  );
}

/** Похож ли проект на зеркальный: большинство прожекторов имеют отражения. */
export function isMirrored(p: Project): boolean {
  if (p.luminaires.length < 4) return false;
  const seen = new Set<string>();
  let paired = 0;
  for (const lamp of p.luminaires) {
    if (seen.has(lamp.id)) continue;
    const group = withTwins(p, [lamp.id]);
    for (const move of group) seen.add(move.id);
    if (group.length > 1) paired += group.length;
  }
  return paired >= p.luminaires.length * 0.75;
}
