import * as THREE from 'three';
import { hallOf, roofAt } from '../core/hall';
import type { Project, Rect } from '../core/project';

/**
 * Оболочка зала: стены, перекрытие или надувной свод, ленты остекления.
 *
 * Рисуется по освещаемой территории (`ground`), а не по площадке: в зале это пол зала,
 * то есть площадка с зонами безопасности. Свет оболочку не считает — она показывает
 * габарит помещения и ограничивает высоту подвеса; исключение — глухие стены, но их
 * учитывает отдельный механизм ограды (`fence`).
 */

const WALL = '#2b3540';
const WALL_EDGE = '#46545f';
const ROOF = '#1e2831';
const GLASS = '#9fc4d8';

function plane(width: number, height: number, color: string, opacity = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide }),
  );
  return mesh;
}

function line(points: number[], color: string, opacity = 1): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

export function roomMesh(project: Project): THREE.Group | null {
  const hall = hallOf(project);
  if (!hall) return null;
  const rect: Rect = project.ground;
  const group = new THREE.Group();
  const along = rect.l >= rect.w;
  const length = along ? rect.l : rect.w;
  const width = along ? rect.w : rect.l;
  const a = width / 2;
  const wallH = hall.kind === 'dome' ? Math.min(hall.wall ?? 2, hall.h * 0.5) : hall.h;

  // Стены — четыре плоскости по периметру пола зала.
  const sides: { w: number; at: [number, number]; rot: number }[] = [
    { w: length, at: [0, -a], rot: 0 },
    { w: length, at: [0, a], rot: Math.PI },
    { w: width, at: [-length / 2, 0], rot: Math.PI / 2 },
    { w: width, at: [length / 2, 0], rot: -Math.PI / 2 },
  ];
  for (const side of sides) {
    const mesh = plane(side.w, wallH, WALL, 0.55);
    mesh.position.set(side.at[0], wallH / 2, side.at[1]);
    mesh.rotation.y = side.rot;
    group.add(mesh);
  }

  // Окна: лента остекления по отмеченным стенам, не выше стены.
  const win = hall.windows;
  if (win) {
    const sill = Math.max(0.2, Math.min(win.sill, wallH - 0.3));
    const top = Math.max(sill + 0.3, Math.min(win.top, wallH));
    const h = top - sill;
    const order = [
      { on: win.sides.near, w: length, at: [0, a] as [number, number], rot: Math.PI },
      { on: win.sides.far, w: length, at: [0, -a] as [number, number], rot: 0 },
      { on: win.sides.left, w: width, at: [-length / 2, 0] as [number, number], rot: Math.PI / 2 },
      { on: win.sides.right, w: width, at: [length / 2, 0] as [number, number], rot: -Math.PI / 2 },
    ];
    for (const side of order) {
      if (!side.on) continue;
      const glass = plane(side.w * 0.92, h, GLASS, 0.5);
      glass.position.set(side.at[0] * 0.998, sill + h / 2, side.at[1] * 0.998);
      glass.rotation.y = side.rot;
      group.add(glass);
    }
  }

  // Перекрытие: плоский потолок или круговой свод поперёк длинной оси.
  if (hall.kind === 'dome') {
    const rise = Math.max(0.3, hall.h - wallH);
    const R = (a * a + rise * rise) / (2 * rise);
    const steps = 28;
    const positions = new Float32Array(steps * 6 * 3);
    let k = 0;
    for (let i = 0; i < steps; i++) {
      const x0 = [-length / 2, length / 2];
      const p = (i: number, x: number) => {
        const t = -a + (i * (2 * a)) / steps;
        const h = wallH + Math.sqrt(Math.max(0, R * R - t * t)) - (R - rise);
        return [x, h, t];
      };
      const a0 = p(i, x0[0]!);
      const b0 = p(i, x0[1]!);
      const a1 = p(i + 1, x0[0]!);
      const b1 = p(i + 1, x0[1]!);
      for (const v of [a0, b0, b1, a0, b1, a1]) {
        positions[k++] = v[0]!;
        positions[k++] = v[1]!;
        positions[k++] = v[2]!;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: ROOF, transparent: true, opacity: 0.42, side: THREE.DoubleSide })));
    // Рёбра свода: конёк и линии у стен — так форма читается и в темноте.
    const ridge: number[] = [-length / 2, hall.h, 0, length / 2, hall.h, 0];
    for (const t of [-a, a]) {
      ridge.push(-length / 2, wallH, t, length / 2, wallH, t);
    }
    for (let i = 0; i <= 8; i++) {
      const x = -length / 2 + (i * length) / 8;
      for (const t of [-a, a]) ridge.push(x, wallH, t, x, hall.h, 0);
    }
    group.add(line(ridge, WALL_EDGE, 0.6));
  } else {
    const ceiling = plane(length, width, ROOF, 0.4);
    ceiling.position.set(0, hall.h, 0);
    ceiling.rotation.x = Math.PI / 2;
    group.add(ceiling);
    const edge: number[] = [];
    for (const t of [-a, a]) edge.push(-length / 2, hall.h, t, length / 2, hall.h, t);
    for (const x of [-length / 2, length / 2]) edge.push(x, hall.h, -a, x, hall.h, a);
    group.add(line(edge, WALL_EDGE, 0.6));
  }

  // Контур пола по стенам.
  const outline = line(
    [-length / 2, 0, -a, length / 2, 0, -a, length / 2, 0, -a, length / 2, 0, a, length / 2, 0, a, -length / 2, 0, a, -length / 2, 0, a, -length / 2, 0, -a],
    WALL_EDGE,
    0.8,
  );
  group.add(outline);

  group.position.set(rect.cx, 0, -rect.cy);
  if (!along) group.rotation.y = Math.PI / 2;
  return group;
}

/** Высота перекрытия над точкой проекта — для подвесов и проверки, что прожектор влезает. */
export function roofHere(project: Project, x: number, y: number): number {
  const hall = hallOf(project);
  if (!hall) return Infinity;
  return roofAt(hall, project.ground, x, y);
}
