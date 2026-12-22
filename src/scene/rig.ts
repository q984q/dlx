import * as THREE from 'three';
import { fenceOf, fenceSpans } from '../core/fence';
import { standBands, standsOf } from '../core/stands';
import { intensityAt, summarize, tableOf } from '../core/photometry';
import { luminaireFlux, type Project } from '../core/project';
import { DEG, frameFromAim, type Vec3 } from '../core/vec';
import { pitchMarks } from '../plan/pitch-marks';
import { sportOf } from '../core/sports';
import { hallOf } from '../core/hall';
import { roomMesh, roofHere } from './room';

/** Проект считает z вверх, а three.js — y вверх. */
export const world = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]);

const PICK = new THREE.Color('#ff4fa0');
const STEEL = new THREE.Color('#5d6b78');
const POLE = '#6d7a87';
const GLASS = new THREE.Color('#fff3cf');

interface Lamp {
  id: string;
  mastId: string;
  at: THREE.Vector3;
  table: ReturnType<typeof tableOf>;
  x: THREE.Vector3;
  y: THREE.Vector3;
  dir: THREE.Vector3;
  /** Наибольшая сила света, кд. */
  peak: number;
  /** Во сколько раз табличное значение больше доли от максимума. */
  scale: number;
}

/** Что рисуем, кроме самого поля: решётчатые мачты и ограду. */
export interface RigDetail {
  /** Решётчатые мачты вместо трубчатых. */
  lattice: boolean;
  /** Ограда по периметру участка. */
  fence: boolean;
  /** Трибуны вдоль бровок. */
  stands: boolean;
}

export const DEFAULT_DETAIL: RigDetail = { lattice: false, fence: true, stands: false };

/** Мачты, прожекторы, лучи и ореолы. Собирается заново при каждой правке: деталей мало. */
export class Rig {
  readonly group = new THREE.Group();
  private lamps: Lamp[] = [];
  private halos: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private readonly glow = glowTexture();
  private readonly picking: THREE.Object3D[] = [];

  rebuild(project: Project, picked: ReadonlySet<string>, rays: boolean, detail: RigDetail = DEFAULT_DETAIL): void {
    this.clear();
    const types = new Map(project.types.map((t) => [t.id, t]));
    // Мачты светлее неба: иначе тёмные стойки пропадают на фоне и кажется, что рамы висят в воздухе.
    const poles = new THREE.MeshBasicMaterial({ color: POLE });
    const boxes: { matrix: THREE.Matrix4; glass: THREE.Matrix4; id: string }[] = [];
    const rayPoints: number[] = [];
    const pickPoints: number[] = [];
    const room = hallOf(project);

    for (const mast of project.masts) {
      const own = project.luminaires.filter((l) => l.mastId === mast.id);
      const facing = Math.atan2(project.pitch.cy - mast.y, project.pitch.cx - mast.x);
      const radius = Math.max(0.14, mast.h * 0.014);
      const mount = room?.mount ?? 'mast';
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius, mast.h, 10), poles);
      pole.position.set(mast.x, mast.h / 2, -mast.y);
      pole.userData.mastId = mast.id;
      // У решётчатой мачты труба остаётся невидимой опорой: по ней удобно попадать мышью.
      pole.visible = mount === 'mast' && !detail.lattice;
      this.group.add(pole);
      this.picking.push(pole);
      if (mount !== 'mast') {
        // В зале опор нет: подвес идёт к перекрытию, кронштейн — к ближайшей стене.
        const top = mount === 'ceiling' ? Math.max(mast.h + 0.2, roofHere(project, mast.x, mast.y)) : mast.h;
        const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, Math.max(0.3, top - mast.h), 6), poles);
        hanger.position.set(mast.x, (mast.h + top) / 2, -mast.y);
        hanger.userData.mastId = mast.id;
        this.group.add(hanger);
        this.picking.push(hanger);
        if (mount === 'wall') {
          const wall = nearestWall(project, mast.x, mast.y);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(wall[0] - mast.x, wall[1] - mast.y), 0.09, 0.09), poles);
          arm.position.set((wall[0] + mast.x) / 2, mast.h, -(wall[1] + mast.y) / 2);
          arm.rotation.y = -Math.atan2(wall[1] - mast.y, wall[0] - mast.x);
          arm.userData.mastId = mast.id;
          this.group.add(arm);
          this.picking.push(arm);
        }
      }
      if (mount === 'mast' && detail.lattice) {
        const mesh = latticeMast(mast);
        mesh.userData.mastId = mast.id;
        this.group.add(mesh);
        this.picking.push(mesh);
      }

      // Прожекторы разложены рядами на раме, чтобы их было видно по отдельности. В расчёте они стоят там, где заданы.
      const sample = types.get(own[0]?.typeId ?? '');
      const pitchW = Math.max(0.7, (sample?.size[0] ?? 0.5) * 1.25);
      const pitchH = Math.max(0.7, (sample?.size[1] ?? 0.5) * 1.35);
      const cols = Math.max(1, Math.ceil(Math.sqrt(own.length * 1.7)));
      const rowsCount = Math.ceil(own.length / cols);
      const stacked = own.every((l) => Math.hypot(l.pos[0] - mast.x, l.pos[1] - mast.y) < 0.2);
      if (own.length) {
        // Вместо сплошной плиты — две тонкие перекладины и стойки по краям: так рама читается и сзади.
        const rig = new THREE.Group();
        rig.position.set(mast.x, 0, -mast.y);
        rig.rotation.y = facing + Math.PI / 2;
        const width = Math.max(0.8, cols * pitchW);
        const low = mast.h - pitchH * 0.55;
        const high = mast.h + (rowsCount - 1) * pitchH + pitchH * 0.55;
        const bar = (y: number, len: number) => {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.09), poles);
          mesh.position.y = y;
          mesh.userData.mastId = mast.id;
          rig.add(mesh);
          this.picking.push(mesh);
        };
        bar(low, width);
        bar(high, width);
        for (const x of [-width / 2, width / 2]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, Math.max(0.3, high - low), 0.08), poles);
          post.position.set(x, (low + high) / 2, 0);
          post.userData.mastId = mast.id;
          rig.add(post);
          this.picking.push(post);
        }
        // Узкая полка под прожекторами: по ней удобно попадать мышью.
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(width, Math.max(0.2, (high - low) * 0.9), 0.05), poles);
        shelf.position.y = (low + high) / 2;
        shelf.visible = false;
        shelf.userData.mastId = mast.id;
        rig.add(shelf);
        this.picking.push(shelf);
        this.group.add(rig);
      }
      own.forEach((l, i) => {
        const type = types.get(l.typeId);
        if (!type) return;
        const c = i % cols;
        const r = Math.floor(i / cols);
        const inRow = r === rowsCount - 1 ? own.length - cols * (rowsCount - 1) : cols;
        const side = stacked ? (c - (inRow - 1) / 2) * pitchW : 0;
        const up = stacked ? r * pitchH : 0;
        const at = world([l.pos[0] - Math.sin(facing) * side, l.pos[1] + Math.cos(facing) * side, l.pos[2] + up]);
        const f = frameFromAim(l.pos, l.aim, l.roll);
        const x = world(f.x);
        const y = world(f.y);
        const dir = world(f.dir);
        const basis = new THREE.Matrix4().makeBasis(x, y, dir.clone().negate());
        const size = new THREE.Vector3(Math.max(0.35, type.size[0]), Math.max(0.35, type.size[1]), Math.max(0.12, type.size[2]));
        const matrix = basis.clone().scale(size).setPosition(at);
        const glass = basis
          .clone()
          .scale(new THREE.Vector3(size.x * 0.9, size.y * 0.9, 1))
          .setPosition(at.clone().addScaledVector(dir, size.z / 2 + 0.01));
        boxes.push({ matrix, glass, id: l.id });
        const { peak } = summarize(type);
        this.lamps.push({ id: l.id, mastId: mast.id, at, table: tableOf(type), x, y, dir, peak: (peak * luminaireFlux(l, type)) / 1000, scale: 1 / peak });
        const aim = world([l.aim[0], l.aim[1], Math.max(0.05, l.aim[2])]);
        (picked.has(l.id) ? pickPoints : rayPoints).push(at.x, at.y, at.z, aim.x, aim.y, aim.z);
      });
    }

    if (boxes.length) {
      const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), boxes.length);
      // Плоскость three.js смотрит по +z, а ось z корпуса направлена от поля, поэтому стекло двустороннее.
      const glasses = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), boxes.length);
      boxes.forEach((b, i) => {
        bodies.setMatrixAt(i, b.matrix);
        bodies.setColorAt(i, picked.has(b.id) ? PICK : STEEL);
        glasses.setMatrixAt(i, b.glass);
        glasses.setColorAt(i, GLASS);
      });
      bodies.userData.lamps = this.lamps.map((l) => l.id);
      this.group.add(bodies, glasses);
      this.picking.push(bodies);
      this.halos = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
        this.lamps.length,
      );
      this.halos.frustumCulled = false;
      this.halos.renderOrder = 3;
      this.group.add(this.halos);
    }
    const shell = roomMesh(project);
    if (shell) this.group.add(shell);
    if (rays && rayPoints.length) this.group.add(lines(rayPoints, '#ffffff', 0.13));
    if (pickPoints.length) this.group.add(lines(pickPoints, '#ff4fa0', 0.95));
    this.group.add(goals(project), hoops(project), courtNet(project));
    // В зале ограды по периметру нет: стены и перекрытие уже нарисованы.
    if (detail.fence && !room) {
      const barrier = fence(project);
      if (barrier) this.group.add(barrier);
    }
    if (detail.stands && !room) this.group.add(stands(project));
  }

  /** Поворачивает ореолы к камере; яркость — по силе света прожектора в её сторону. */
  face(camera: THREE.PerspectiveCamera): void {
    const { halos } = this;
    if (!halos) return;
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    const v = new THREE.Vector3();
    this.lamps.forEach((l, i) => {
      v.subVectors(camera.position, l.at);
      const distance = v.length();
      v.divideScalar(distance);
      const share = intensityAt(l.table, v.dot(l.dir), v.dot(l.x), v.dot(l.y)) * l.scale;
      // Зрачок сжимает яркость примерно логарифмически: 1 % силы света ещё заметен, 100 % слепит.
      const glare = share > 0 ? Math.max(0, 1 + Math.log10(share) / 3) : 0;
      // Сзади прожектор почти не светит в камеру, но всё равно горит — ореол должен это показать.
      const bright = Math.max(0.16, glare);
      const size = (1.1 + glare * glare * 7) * Math.max(0.6, distance / 90);
      m.compose(l.at, camera.quaternion, new THREE.Vector3(size, size, 1));
      halos.setMatrixAt(i, m);
      halos.setColorAt(i, color.setScalar(0.05 + 0.95 * bright * bright));
    });
    halos.instanceMatrix.needsUpdate = true;
    if (halos.instanceColor) halos.instanceColor.needsUpdate = true;
  }

  /** Что под лучом указателя: прожектор или мачта. */
  pick(ray: THREE.Raycaster): { lampId?: string; mastId?: string } | null {
    const hit = ray.intersectObjects(this.picking, false)[0];
    if (!hit) return null;
    const ids = hit.object.userData.lamps as string[] | undefined;
    if (ids && hit.instanceId !== undefined) return { lampId: ids[hit.instanceId] };
    return { mastId: hit.object.userData.mastId as string };
  }

  private clear(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.group.clear();
    this.lamps = [];
    this.halos = null;
    this.picking.length = 0;
  }

  dispose(): void {
    this.clear();
    this.glow.dispose();
  }
}

function lines(points: number[], color: string, opacity: number): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false }));
}

function goals(project: Project): THREE.Group {
  const { pitch } = project;
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const sport = sportOf(project);
  const { goal } = pitchMarks(length, along ? pitch.w : pitch.l, sport.id);
  const group = new THREE.Group();
  if (goal.width === 0) return group;
  const material = new THREE.MeshBasicMaterial({ color: '#e9ede8' });
  const bar = (from: THREE.Vector3, to: THREE.Vector3) => {
    const d = new THREE.Vector3().subVectors(to, from);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, d.length(), 6), material);
    mesh.position.copy(from).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    group.add(mesh);
  };
  for (const s of [-1, 1]) {
    const x = (s * length) / 2;
    const z = goal.width / 2;
    const top = (dz: number) => new THREE.Vector3(x, goal.height, dz);
    const foot = (dz: number) => new THREE.Vector3(x, 0, dz);
    const back = (dz: number) => new THREE.Vector3(x + s * goal.depth, 0, dz);
    bar(foot(-z), top(-z));
    bar(foot(z), top(z));
    bar(top(-z), top(z));
    bar(top(-z), back(-z));
    bar(top(z), back(z));
    bar(back(-z), back(z));
  }
  group.position.set(pitch.cx, 0, -pitch.cy);
  if (!along) group.rotation.y = Math.PI / 2;
  return group;
}


/**
 * Баскетбольные кольца: стойка за лицевой, щит 1,8 × 1,05 м, кольцо на 3,05 м.
 * Рисуется простыми телами: важен силуэт и высота, а не точная геометрия крепления.
 */
function hoops(project: Project): THREE.Group {
  const { pitch } = project;
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const sport = sportOf(project);
  const marks = pitchMarks(length, along ? pitch.w : pitch.l, sport.id);
  const group = new THREE.Group();
  if (!marks.hoops?.length) return group;
  const steel = new THREE.MeshBasicMaterial({ color: '#b9c6cf' });
  const board = new THREE.MeshBasicMaterial({ color: '#eef3ee', transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const rim = new THREE.MeshBasicMaterial({ color: '#ff6a2b' });
  for (const hoop of marks.hoops) {
    const sign = Math.sign(hoop.x);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, hoop.rim + 0.9, 8), steel);
    const poleX = sign * (length / 2 + 0.8);
    pole.position.set(poleX, (hoop.rim + 0.9) / 2, 0);
    group.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(poleX - hoop.board) + 0.3, 0.1, 0.1), steel);
    arm.position.set((poleX + hoop.board) / 2, hoop.rim + 0.05, 0);
    group.add(arm);
    const shield = new THREE.Mesh(new THREE.PlaneGeometry(hoop.boardWidth, hoop.boardHeight), board);
    // По FIBA низ щита — 2,90 м, значит центр на 2,90 + 1,05 / 2.
    shield.position.set(hoop.board, 2.9 + hoop.boardHeight / 2, 0);
    shield.rotation.y = Math.PI / 2;
    group.add(shield);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.02, 6, 20), rim);
    ring.position.set(hoop.x, hoop.rim, 0);
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }
  group.position.set(pitch.cx, 0, -pitch.cy);
  if (!along) group.rotation.y = Math.PI / 2;
  return group;
}

/**
 * Сетка поперёк площадки: стойки по боковым линиям, полотно с верхним тросом.
 * У волейбола 2,43 м, у тенниса 1,07 м у стоек и 0,914 м по центру.
 */
function courtNet(project: Project): THREE.Group {
  const { pitch } = project;
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const sport = sportOf(project);
  const { net: netMark } = pitchMarks(length, along ? pitch.w : pitch.l, sport.id);
  const group = new THREE.Group();
  if (!netMark) return group;
  const half = netMark.length / 2;
  const steel = new THREE.MeshBasicMaterial({ color: '#9fb0bd' });
  // Полотно — та же ячеистая текстура, что у ограды: так сетка читается и в темноте.
  const cloth = netTexture().clone();
  cloth.needsUpdate = true;
  cloth.repeat.set(Math.max(1, Math.round(netMark.length / 0.35)), Math.max(1, Math.round(netMark.centre / 0.35)));
  cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(netMark.length, netMark.centre),
    new THREE.MeshBasicMaterial({ map: cloth, color: '#e8f0ee', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  );
  mesh.position.set(0, netMark.centre / 2, 0);
  mesh.rotation.y = Math.PI / 2;
  group.add(mesh);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, netMark.length), new THREE.MeshBasicMaterial({ color: '#f4f8f4' }));
  tape.position.set(0, netMark.centre, 0);
  group.add(tape);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, netMark.height, 8), steel);
    post.position.set(0, netMark.height / 2, s * (half + 0.4));
    group.add(post);
  }
  group.position.set(pitch.cx, 0, -pitch.cy);
  if (!along) group.rotation.y = Math.PI / 2;
  return group;
}

/**
 * Решётчатая мачта: четыре пояса, кольца жёсткости и раскосы. Рисуется линиями — на ночном фоне
 * так читается силуэт, а не сплошная труба, и это стоит копейки по сравнению с сотнями цилиндров.
 */
/** Точка на ближайшей стене пола зала: к ней идёт кронштейн. */
function nearestWall(project: Project, x: number, y: number): [number, number] {
  const { ground } = project;
  const x0 = ground.cx - ground.l / 2;
  const x1 = ground.cx + ground.l / 2;
  const y0 = ground.cy - ground.w / 2;
  const y1 = ground.cy + ground.w / 2;
  const options: [number, number, number][] = [
    [Math.min(x1, Math.max(x0, x)), y0, Math.abs(y - y0)],
    [Math.min(x1, Math.max(x0, x)), y1, Math.abs(y1 - y)],
    [x0, Math.min(y1, Math.max(y0, y)), Math.abs(x - x0)],
    [x1, Math.min(y1, Math.max(y0, y)), Math.abs(x1 - x)],
  ];
  options.sort((a, b) => a[2] - b[2]);
  const best = options[0]!;
  return [best[0], best[1]];
}

function latticeMast(mast: { x: number; y: number; h: number }): THREE.LineSegments {
  const width = Math.min(2.2, Math.max(0.6, mast.h * 0.055));
  const half = width / 2;
  const bays = Math.max(3, Math.round(mast.h / 1.6));
  const step = mast.h / bays;
  const points: number[] = [];
  const push = (a: [number, number, number], b: [number, number, number]) => points.push(...a, ...b);
  const corner = (i: number, z: number): [number, number, number] => {
    const sx = i === 0 || i === 3 ? -half : half;
    const sy = i < 2 ? -half : half;
    return [mast.x + sx, z, -mast.y + sy];
  };
  // Пояса.
  for (let i = 0; i < 4; i++) push(corner(i, 0), corner(i, mast.h));
  // Кольца и раскосы по каждой грани.
  for (let b = 0; b <= bays; b++) {
    const z = b * step;
    for (let i = 0; i < 4; i++) push(corner(i, z), corner((i + 1) % 4, z));
    if (b === bays) break;
    const next = z + step;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      push(corner(i, z), corner(j, next));
      push(corner(j, z), corner(i, next));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#8b98a5', transparent: true, opacity: 0.95 }));
}

/**
 * Трибуны: ступени, сиденья и ограждение первого ряда. Полосы берутся из проекта — вдоль бровок
 * и, если отмечено, за воротами, поэтому высота и подъём видны так же, как в задании.
 * Первый ряд стоит у самой бровки, дальше ряды уходят от поля и поднимаются.
 */
function stands(project: Project): THREE.Group {
  const group = new THREE.Group();
  const bands = standBands(project);
  const { rows, tread, rise } = standsOf(project);
  if (bands.length === 0) return group;
  const stepGeometry = new THREE.BoxGeometry(1, 1, tread);
  const seatGeometry = new THREE.BoxGeometry(1, 0.16, tread * 0.42);
  const steps = new THREE.InstancedMesh(stepGeometry, new THREE.MeshBasicMaterial({ color: '#414c58' }), rows * bands.length);
  const seats = new THREE.InstancedMesh(seatGeometry, new THREE.MeshBasicMaterial({ color: '#57646f' }), rows * bands.length);
  const railBars: number[] = [];
  const matrix = new THREE.Matrix4();
  const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const straight = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const spot = new THREE.Vector3();
  let i = 0;
  for (const band of bands) {
    const alongY = band.along === 'y';
    const across = alongY ? band.to[1] - band.from[1] : band.to[0] - band.from[0];
    const low = alongY ? band.from[0] : band.from[1];
    const high = alongY ? band.to[0] : band.to[1];
    const centre = alongY ? project.pitch.cy : project.pitch.cx;
    // Кромка первого ряда — та, что ближе к полю; ряды уходят от поля и поднимаются.
    const front = Math.abs(low - centre) < Math.abs(high - centre) ? low : high;
    const inward = Math.sign(centre - front);
    const middle = alongY ? (band.from[1] + band.to[1]) / 2 : (band.from[0] + band.to[0]) / 2;
    const q = alongY ? turned : straight;
    for (let r = 0; r < rows; r++) {
      const top = (r + 1) * rise;
      const row = front - inward * (r * tread + tread / 2);
      spot.set(alongY ? row : middle, top / 2, -(alongY ? middle : row));
      matrix.compose(spot, q, scale.set(across, top, 1));
      steps.setMatrixAt(i, matrix);
      const seat = row + inward * tread * 0.2;
      spot.set(alongY ? seat : middle, top + 0.08, -(alongY ? middle : seat));
      matrix.compose(spot, q, scale.set(across * 0.98, 1, 1));
      seats.setMatrixAt(i, matrix);
      i++;
    }
    // Ограждение перед первым рядом.
    const rail = front + inward * 0.35;
    for (let d = -across / 2; d < across / 2; d += 2.5) {
      const x = alongY ? rail : middle + d;
      const y = alongY ? middle + d : rail;
      railBars.push(x, 0, -y, x, 1.05, -y);
    }
    if (alongY) railBars.push(rail, 1.05, -(middle - across / 2), rail, 1.05, -(middle + across / 2));
    else railBars.push(middle - across / 2, 1.05, -rail, middle + across / 2, 1.05, -rail);
  }
  group.add(steps, seats);
  const rails = new THREE.BufferGeometry();
  rails.setAttribute('position', new THREE.Float32BufferAttribute(railBars, 3));
  group.add(new THREE.LineSegments(rails, new THREE.LineBasicMaterial({ color: '#8d9aa6', transparent: true, opacity: 0.85 })));
  return group;
}

/**
 * Ограда по периметру участка: столбы, три нитки и полотно. Размеры, отступ и стороны
 * берутся из проекта; глухой забор рисуется плотным полотном, сетка — прозрачным.
 */
function fence(project: Project): THREE.Group | null {
  const cfg = fenceOf(project);
  const spans = fenceSpans(project);
  if (!cfg.enabled || spans.length === 0) return null;
  const group = new THREE.Group();
  const { height } = cfg;
  const net = new THREE.MeshBasicMaterial(
    cfg.opaque
      ? { color: '#2f3a44', side: THREE.DoubleSide }
      : { map: netTexture(), color: '#b9c4cd', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false },
  );
  const spots: [number, number][] = [];
  const lines: number[] = [];
  for (const span of spans) {
    const [ax, ay] = span.from;
    const [bx, by] = span.to;
    const length = Math.hypot(bx - ax, by - ay);
    // Столбы через 3 м; последний угол ставится, чтобы пролёты не рвались.
    const n = Math.max(1, Math.round(length / 3));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      spots.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
    for (const y of [0.35, 1.25, Math.max(0.5, height - 0.06)]) {
      lines.push(ax, y, -ay, bx, y, -by);
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(length, height), net);
    mesh.position.set((ax + bx) / 2, height / 2, -(ay + by) / 2);
    mesh.rotation.y = Math.abs(ax - bx) < 1e-6 ? Math.PI / 2 : 0;
    group.add(mesh);
  }
  const post = new THREE.BoxGeometry(0.09, height, 0.09);
  const posts = new THREE.InstancedMesh(post, new THREE.MeshBasicMaterial({ color: '#59636e' }), spots.length);
  const matrix = new THREE.Matrix4();
  spots.forEach(([x, y], i) => {
    matrix.makeTranslation(x, height / 2, -y);
    posts.setMatrixAt(i, matrix);
  });
  group.add(posts);
  const rails = new THREE.BufferGeometry();
  rails.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  group.add(new THREE.LineSegments(rails, new THREE.LineBasicMaterial({ color: '#6c7884', transparent: true, opacity: 0.9 })));
  return group;
}

/** Ячеистая текстура сетки-рабицы: одна на все ограды, пересоздавать её незачем. */
let net: THREE.Texture | null = null;
const netTexture = (): THREE.Texture => (net ??= makeNetTexture());

function makeNetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgb(255 255 255 / 0.9)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 64; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 64);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(64, i);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(24, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgb(255 255 255 / 1)');
  g.addColorStop(0.08, 'rgb(255 248 225 / 0.85)');
  g.addColorStop(0.3, 'rgb(255 236 190 / 0.22)');
  g.addColorStop(1, 'rgb(255 226 160 / 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const lookFrom = (x: number, y: number, z: number, azimuth: number, down = 0): [THREE.Vector3, THREE.Vector3] => {
  const eye = world([x, y, z]);
  const reach = 30;
  const target = world([x + Math.cos(azimuth * DEG) * reach, y + Math.sin(azimuth * DEG) * reach, z - Math.tan(down * DEG) * reach]);
  return [eye, target];
};
