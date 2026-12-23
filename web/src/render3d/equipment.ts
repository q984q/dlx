/**
 * Инвентарь площадки: то, что стоит на поле и по чему видно, какой это вид спорта. Раньше в 3D на
 * любом объекте стояли футбольные ворота с сеткой — и на волейболе, и в бассейне. Здесь у каждого
 * вида свой инвентарь по правилам: ворота, сетка, щиты с кольцами или H-образные стойки.
 *
 * Размеры — из правил вида спорта:
 *  - футбол: 7,32 × 2,44 м, сетка глубиной 2 м (FIFA Laws of the Game);
 *  - мини-футбол и гандбол: 3 × 2 м (FIFA Futsal, IHF);
 *  - хоккей на траве: 3,66 × 2,14 м (FIH);
 *  - хоккей с шайбой: 1,83 × 1,22 м (IIHF);
 *  - регби: H-стойки — штанги 5,6 м, перекладина на 3 м, стойки ещё 3 м (World Rugby);
 *  - баскетбол: щит 1,8 × 1,05 м, кольцо на 3,05 м, в 1,575 м от линии (FIBA);
 *  - волейбол: сетка 1 × 9,5–10 м, верх 2,43 м (FIVB, мужской);
 *  - теннис: сетка 12,8 м, 1,07 м у стоек и 0,914 м в центре (ITF);
 *  - бадминтон: сетка 6,1 м, 1,55 м у стоек и 1,524 м в центре (BWF).
 */
import * as THREE from 'three';
import type { Area } from '../model';

const WHITE = '#e6ecf5';
const NET = '#cfd8e8';

/** The field in its own axes: u along the length, v along the width. */
interface Frame {
  at: (u: number, v: number, z: number) => THREE.Vector3;
  length: number;
  width: number;
  level: number;
}

function frameOf(field: Area, level: number): Frame {
  const long = field.width >= field.height;
  const [ax, ay] = long ? [field.ax, field.ay] : [field.ay, field.ax];
  const length = Math.max(field.width, field.height);
  const width = Math.min(field.width, field.height);
  const at = (u: number, v: number, z: number) =>
    new THREE.Vector3(
      field.center[0] + ax[0] * u + ay[0] * v,
      field.center[1] + ax[1] * u + ay[1] * v,
      level + z,
    );
  return { at, length, width, level };
}

/** A round bar between two points. */
function bar(group: THREE.Group, material: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 8), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  group.add(mesh);
}

/** A net as thin lines: `across` runs along the width, `depth` is how far the net goes back. */
function netMass(group: THREE.Group, frame: Frame, front: number, back: number, half: number, height: number, drop: number) {
  const points: number[] = [];
  const line = (a: THREE.Vector3, b: THREE.Vector3) => points.push(...a.toArray(), ...b.toArray());
  for (let k = 0; k <= 16; k++) {
    const v = -half + (k * 2 * half) / 16;
    line(frame.at(front, v, height), frame.at(back, v, height * drop));
    line(frame.at(back, v, height * drop), frame.at(back, v, 0));
  }
  for (let k = 0; k <= 5; k++) {
    const z = (k * height * drop) / 5;
    line(frame.at(back, -half, z), frame.at(back, half, z));
    line(frame.at(front, -half, (k * height) / 5), frame.at(back, -half, z));
    line(frame.at(front, half, (k * height) / 5), frame.at(back, half, z));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: NET, transparent: true, opacity: 0.35 })));
}

/** A goal of the given mouth, depth and net drop. */
function goalPair(
  frame: Frame,
  { mouth, height, depth, drop = 0.75, posts = 0.08 }: { mouth: number; height: number; depth: number; drop?: number; posts?: number },
): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: WHITE });
  const half = mouth / 2;
  for (const end of [-1, 1]) {
    const front = (end * frame.length) / 2;
    const back = front + end * depth;
    bar(group, material, frame.at(front, -half, 0), frame.at(front, -half, height), posts);
    bar(group, material, frame.at(front, half, 0), frame.at(front, half, height), posts);
    bar(group, material, frame.at(front, -half, height), frame.at(front, half, height), posts);
    netMass(group, frame, front, back, half, height, drop);
  }
  return group;
}

/** Corner flags, 1,5 m, as every ball game on grass has them. */
function cornerFlags(frame: Frame): THREE.Group {
  const group = new THREE.Group();
  const white = new THREE.MeshBasicMaterial({ color: WHITE });
  const flag = new THREE.MeshBasicMaterial({ color: '#ffd166', side: THREE.DoubleSide });
  for (const u of [-1, 1]) {
    for (const v of [-1, 1]) {
      const corner = frame.at((u * frame.length) / 2, (v * frame.width) / 2, 0);
      const top = corner.clone().setZ(frame.level + 1.5);
      bar(group, white, corner, top, 0.03);
      const cloth = new THREE.BufferGeometry().setFromPoints([
        top,
        top.clone().setZ(frame.level + 1.15),
        frame.at((u * frame.length) / 2 - u * 0.5, (v * frame.width) / 2, 1.33),
      ]);
      group.add(new THREE.Mesh(cloth, flag));
    }
  }
  return group;
}

/** A net across the middle of the court, with its posts: volleyball, tennis, badminton. */
function middleNet(
  frame: Frame,
  { height, centre, span, posts }: { height: number; centre?: number; span: number; posts: number },
): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: WHITE });
  const half = span / 2;
  const c = centre ?? height;
  for (const v of [-half, half]) {
    bar(group, material, frame.at(0, v, 0), frame.at(0, v, posts), 0.04);
  }
  // The tape at the top follows the sag of the net: low in the middle, post-high at the ends.
  const tape: THREE.Vector3[] = [];
  const mesh: number[] = [];
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const v = -half + 2 * half * t;
    const top = height + (posts - height) * 4 * (t - 0.5) ** 2;
    tape.push(frame.at(0, v, top));
    mesh.push(...frame.at(0, v, top).toArray(), ...frame.at(0, v, top - c).toArray());
  }
  const band = new THREE.BufferGeometry().setFromPoints(tape);
  group.add(new THREE.Line(band, new THREE.LineBasicMaterial({ color: WHITE })));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh, 3));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: NET, transparent: true, opacity: 0.5 })));
  return group;
}

/** Backboard, rim and post at both ends: basketball (FIBA). */
function baskets(frame: Frame): THREE.Group {
  const group = new THREE.Group();
  const board = new THREE.MeshBasicMaterial({ color: '#f2f5fa', transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const metal = new THREE.MeshBasicMaterial({ color: '#ffd166' });
  // The length axis in world coordinates, flat on the ground: the board looks along it.
  const along = frame.at(1, 0, 0).sub(frame.at(0, 0, 0)).setZ(0).normalize();
  for (const end of [-1, 1]) {
    const line = (end * frame.length) / 2;
    const face = line - end * 1.2; // FIBA: лицо щита в 1,2 м от линии
    const centre = frame.at(face, 0, 3.425); // щит 1,8 × 1,05 м, низ на 2,90 м
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.05), board);
    mesh.position.copy(centre);
    // Сцена Z-up: «верх» для lookAt — ось z, иначе щит встаёт на ребро и 1,8 м уходят в высоту.
    mesh.up.set(0, 0, 1);
    const inward = centre.clone().addScaledVector(along, -end);
    mesh.lookAt(inward);
    group.add(mesh);
    // Кольцо 0,45 м на высоте 3,05 м, центр в 1,575 м от линии.
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.02, 6, 24), metal);
    rim.position.copy(frame.at(line - end * 1.575, 0, 3.05));
    rim.rotation.x = Math.PI / 2;
    group.add(rim);
    // Стойка за щитом и кронштейн к кольцу.
    const foot = frame.at(face - end * 0.6, 0, 0);
    bar(group, metal, foot, foot.clone().setZ(frame.level + 3.5), 0.06);
    bar(group, metal, frame.at(face, 0, 3.05), foot.clone().setZ(frame.level + 3.05), 0.04);
  }
  return group;
}

/** H-shaped rugby posts: 5,6 m apart, crossbar at 3 m, uprights 3 m higher. */
function rugbyPosts(frame: Frame): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: WHITE });
  for (const end of [-1, 1]) {
    const line = (end * frame.length) / 2;
    for (const v of [-2.8, 2.8]) {
      bar(group, material, frame.at(line, v, 0), frame.at(line, v, 6), 0.06);
    }
    bar(group, material, frame.at(line, -2.8, 3), frame.at(line, 2.8, 3), 0.05);
  }
  return group;
}

/**
 * The equipment of a sport, in the 3D scene. An object with no equipment of its own (a running
 * track, a pool, a bare drawing) gets an empty group rather than the goals of a football pitch.
 */
export function sportEquipment(marking: string | undefined, field: Area, level: number): THREE.Group {
  const frame = frameOf(field, level);
  switch (marking) {
    case 'futsal':
    case 'handball':
      return goalPair(frame, { mouth: 3, height: 2, depth: 1, posts: 0.05 });
    case 'field-hockey':
      return goalPair(frame, { mouth: 3.66, height: 2.14, depth: 0.9, posts: 0.05 });
    case 'ice-hockey':
      return goalPair(frame, { mouth: 1.83, height: 1.22, depth: 1, drop: 0.6, posts: 0.04 });
    case 'basketball':
      return baskets(frame);
    case 'volleyball':
      return middleNet(frame, { height: 2.43, span: Math.min(10, frame.width + 2), posts: 2.55 });
    case 'tennis':
      return middleNet(frame, { height: 1.07, centre: 0.914, span: frame.width + 1.83, posts: 1.07 });
    case 'badminton':
      return middleNet(frame, { height: 1.524, centre: 0.76, span: Math.min(6.1, frame.width), posts: 1.55 });
    case 'rugby':
      return rugbyPosts(frame);
    case 'pool':
    case 'athletics':
    case 'none':
      return new THREE.Group();
    default: {
      // Football and the universal court: goals whose mouth follows the size of the pitch.
      const group = goalPair(frame, {
        mouth: frame.length >= 60 ? 7.32 : 3,
        height: frame.length >= 60 ? 2.44 : 2,
        depth: frame.length >= 60 ? 2 : 1,
      });
      group.add(cornerFlags(frame));
      return group;
    }
  }
}
