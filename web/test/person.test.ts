import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorker, WORKER_HEIGHT, type Worker } from '../src/render3d/person';

const FILE = new URL('../public/models/quaternius-worker.glb', import.meta.url);

/** The worker as the viewer builds it, standing at the origin facing +X in a Z-up scene. */
async function worker(): Promise<Worker> {
  const bytes = readFileSync(FILE);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  const built = buildWorker(gltf.scene, () => new THREE.MeshBasicMaterial());
  // World positions of the bones only make sense in a scene that has been updated.
  const scene = new THREE.Scene();
  scene.add(built.root);
  scene.updateMatrixWorld(true);
  return built;
}

/** Where a bone ended up, in the metres of the scene: x ahead, y to the left, z up. */
function at(worker: Worker, bone: string): THREE.Vector3 {
  const found = worker.root.getObjectByName(bone);
  expect(found, `${bone} нет в модели`).toBeTruthy();
  worker.root.updateMatrixWorld(true);
  return new THREE.Vector3().setFromMatrixPosition(found!.matrixWorld);
}

describe('the worker on the pitch', () => {
  let figure: Worker;

  beforeAll(async () => {
    figure = await worker();
  });

  it('is a person of human stature, standing on the ground', () => {
    expect(figure.height).toBeGreaterThan(1.6);
    expect(figure.height).toBeLessThan(2.05);
    expect(Math.abs(figure.height - WORKER_HEIGHT)).toBeLessThan(0.15);
    // The head is where a head is, the feet are on the ground.
    expect(at(figure, 'Head').z).toBeGreaterThan(1.55);
    expect(Math.abs(at(figure, 'FootL').z)).toBeLessThan(0.05);
  });

  it('stands with the arms down at the sides instead of in a T-pose', () => {
    figure.pose(0, 0);
    for (const [hand, side] of [
      ['HandL', 1],
      ['HandR', -1],
    ] as const) {
      const point = at(figure, hand);
      // A hand beside the hip: out to the side, at hip height, close to the body.
      expect(point.y * side, `${hand}: ${point.y.toFixed(2)}`).toBeGreaterThan(0.05);
      expect(point.y * side, `${hand}: ${point.y.toFixed(2)}`).toBeLessThan(0.4);
      expect(point.z).toBeGreaterThan(0.75);
      expect(point.z).toBeLessThan(1.25);
      expect(Math.abs(point.x)).toBeLessThan(0.3);
    }
    // Both feet stay on the ground.
    for (const foot of ['FootL', 'FootR']) {
      const point = at(figure, foot);
      expect(Math.abs(point.z)).toBeLessThan(0.1);
    }
  });

  it('walks: legs and arms swing in antiphase, the feet leave the ground', () => {
    figure.pose(Math.PI / 2, 0.36);
    const front = at(figure, 'FootL');
    const back = at(figure, 'FootR');
    // The figure faces +X, so a step is a difference along x.
    expect(front.x - back.x).toBeGreaterThan(0.3);
    // The arm opposite the front leg goes back.
    const handL = at(figure, 'HandL');
    const handR = at(figure, 'HandR');
    expect(handL.x).toBeLessThan(handR.x);
    // A stepping foot is lifted, not dragged through the ground.
    expect(Math.max(front.z, back.z)).toBeGreaterThan(0.03);

    // The other half of the cycle mirrors the first.
    figure.pose(-Math.PI / 2, 0.36);
    expect(at(figure, 'FootR').x - at(figure, 'FootL').x).toBeGreaterThan(0.3);
  });

  it('comes back to a standstill after walking', () => {
    figure.pose(0, 0);
    const left = at(figure, 'HandL');
    figure.pose(3, 0);
    const again = at(figure, 'HandL');
    // Without a stride the pose is the stance again, whatever phase the walk had reached.
    expect(Math.abs(again.x - left.x)).toBeLessThan(0.02);
    expect(Math.abs(again.z - left.z)).toBeLessThan(0.02);
  });
});
