import * as THREE from 'three';
import { intensityAt, summarize, tableOf } from '../core/photometry';
import { luminaireFlux, type Project } from '../core/project';
import { DEG, frameFromAim, type Vec3 } from '../core/vec';
import { pitchMarks } from '../plan/pitch-marks';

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

    for (const mast of project.masts) {
      const own = project.luminaires.filter((l) => l.mastId === mast.id);
      const facing = Math.atan2(project.pitch.cy - mast.y, project.pitch.cx - mast.x);
      const radius = Math.max(0.14, mast.h * 0.014);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius, mast.h, 10), poles);
      pole.position.set(mast.x, mast.h / 2, -mast.y);
      pole.userData.mastId = mast.id;
      // У решётчатой мачты труба остаётся невидимой опорой: по ней удобно попадать мышью.
      pole.visible = !detail.lattice;
      this.group.add(pole);
      this.picking.push(pole);
      if (detail.lattice) {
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
    if (rays && rayPoints.length) this.group.add(lines(rayPoints, '#ffffff', 0.13));
    if (pickPoints.length) this.group.add(lines(pickPoints, '#ff4fa0', 0.95));
    this.group.add(goals(project));
    if (detail.fence) this.group.add(fence(project));
    if (detail.stands) this.group.add(stands(project));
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

function goals({ pitch }: Project): THREE.Group {
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const { goal } = pitchMarks(length, along ? pitch.w : pitch.l);
  const group = new THREE.Group();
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
 * Решётчатая мачта: четыре пояса, кольца жёсткости и раскосы. Рисуется линиями — на ночном фоне
 * так читается силуэт, а не сплошная труба, и это стоит копейки по сравнению с сотнями цилиндров.
 */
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
 * Трибуны вдоль бровок: ступени, сиденья и ограждение первого ряда. Размеры берутся из
 * проекта, поэтому подъём ряда и отступ видно так же, как в задании. В расчёт не входят.
 */
function stands({ pitch, stands }: Project): THREE.Group {
  const group = new THREE.Group();
  const cfg = stands ?? { rows: 8, tread: 0.9, rise: 0.4, gap: 8 };
  const { rows, tread, rise, gap } = cfg;
  const length = pitch.l + 10;
  const step = new THREE.BoxGeometry(length, 1, tread);
  const seat = new THREE.BoxGeometry(length * 0.98, 0.16, tread * 0.42);
  const steps = new THREE.InstancedMesh(step, new THREE.MeshBasicMaterial({ color: '#414c58' }), rows * 2);
  const seats = new THREE.InstancedMesh(seat, new THREE.MeshBasicMaterial({ color: '#57646f' }), rows * 2);
  const railBars: number[] = [];
  const matrix = new THREE.Matrix4();
  let i = 0;
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      const offset = pitch.w / 2 + gap + r * tread;
      const top = (r + 1) * rise;
      // Каждый ряд — ступень от земли до своей высоты: так видно подъём трибуны.
      matrix.makeScale(1, top, 1).setPosition(pitch.cx, top / 2, -(pitch.cy + side * offset));
      steps.setMatrixAt(i, matrix);
      matrix.makeTranslation(pitch.cx, top + 0.08, -(pitch.cy + side * (offset - tread * 0.2)));
      seats.setMatrixAt(i, matrix);
      i++;
    }
    // Ограждение перед первым рядом.
    const edge = pitch.w / 2 + gap - 0.35;
    const y0 = 1.05;
    for (let x = -length / 2; x < length / 2; x += 2.5) {
      railBars.push(pitch.cx + x, 0, -(pitch.cy + side * edge), pitch.cx + x, y0, -(pitch.cy + side * edge));
    }
    railBars.push(pitch.cx - length / 2, y0, -(pitch.cy + side * edge), pitch.cx + length / 2, y0, -(pitch.cy + side * edge));
  }
  group.add(steps, seats);
  const rails = new THREE.BufferGeometry();
  rails.setAttribute('position', new THREE.Float32BufferAttribute(railBars, 3));
  group.add(new THREE.LineSegments(rails, new THREE.LineBasicMaterial({ color: '#8d9aa6', transparent: true, opacity: 0.85 })));
  return group;
}

/** Ограда по периметру участка: столбы, три нитки и полупрозрачная сетка. */
function fence({ pitch }: Project): THREE.Group {
  const group = new THREE.Group();
  const margin = 3;
  const halfL = pitch.l / 2 + margin;
  const halfW = pitch.w / 2 + margin;
  const height = 2.4;
  const left = pitch.cx - halfL;
  const right = pitch.cx + halfL;
  const near = pitch.cy - halfW;
  const far = pitch.cy + halfW;
  // Столбы ставятся через 3 м по всему периметру.
  const spots: [number, number][] = [];
  const step = 3;
  for (let x = left; x <= right + 0.01; x += step) spots.push([x, near], [x, far]);
  for (let y = near; y <= far + 0.01; y += step) spots.push([left, y], [right, y]);
  const post = new THREE.BoxGeometry(0.09, height, 0.09);
  const posts = new THREE.InstancedMesh(post, new THREE.MeshBasicMaterial({ color: '#59636e' }), spots.length);
  const matrix = new THREE.Matrix4();
  spots.forEach(([x, y], i) => {
    matrix.makeTranslation(x, height / 2, -y);
    posts.setMatrixAt(i, matrix);
  });
  group.add(posts);
  const lines: number[] = [];
  for (const y of [0.35, 1.25, height - 0.06]) {
    lines.push(left, y, -near, right, y, -near, right, y, -near, right, y, -far, right, y, -far, left, y, -far, left, y, -far, left, y, -near);
  }
  const rails = new THREE.BufferGeometry();
  rails.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  group.add(new THREE.LineSegments(rails, new THREE.LineBasicMaterial({ color: '#6c7884', transparent: true, opacity: 0.9 })));
  // Сетка: четыре полосы с ячеистой текстурой. Ночью она почти прозрачная, днём читается.
  const net = new THREE.MeshBasicMaterial({
    map: netTexture(),
    color: '#b9c4cd',
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const along = new THREE.PlaneGeometry(halfL * 2, height);
  const across = new THREE.PlaneGeometry(halfW * 2, height);
  const add = (geo: THREE.PlaneGeometry, x: number, y: number, rotY: number) => {
    const mesh = new THREE.Mesh(geo, net);
    mesh.position.set(x, height / 2, -y);
    mesh.rotation.y = rotY;
    group.add(mesh);
  };
  add(along, pitch.cx, near, 0);
  add(along, pitch.cx, far, 0);
  add(across, left, pitch.cy, Math.PI / 2);
  add(across, right, pitch.cy, Math.PI / 2);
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
