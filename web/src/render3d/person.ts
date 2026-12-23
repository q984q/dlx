/**
 * The person on the pitch.
 *
 * A figure of boxes was enough to show where somebody stands, but not enough to look at: at a
 * distance it read as a toy. This is a ready-made worker — hard hat, hi-vis vest, work trousers —
 * from the Quaternius «Ultimate Modular Men» pack, CC0, so it can be shipped with the program.
 *
 * The model comes in a T-pose with a skeleton and no animation, so the stance and the walk are set
 * here by the bones: arms down at the sides, a step that swings legs and arms in antiphase, knees
 * bending on the leg that goes back. Bone rotations are applied on top of the rest pose of each
 * bone — a bone's local axes are its own, not the world's, and `rest × turn` is the only composition
 * that keeps the shoulders where they are.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Height of the model as it is shipped, m: the scene scales it to the stature of the viewer. */
export const WORKER_HEIGHT = 1.86;

export interface Worker {
  /** Feet at the origin, facing +X in the scene's Z-up axes. */
  root: THREE.Group;
  /** Stature of the model itself, m. */
  height: number;
  /**
   * Puts the figure in a step. `phase` grows with the distance walked; `swing` is how far each leg
   * turns, in radians — 0 for standing, about 0,36 for a walk. Without a stride the figure breathes.
   */
  pose: (phase: number, swing: number) => void;
}

type Bones = Record<string, THREE.Bone | undefined>;

const NAMES = {
  armL: 'UpperArmL',
  armR: 'UpperArmR',
  elbowL: 'LowerArmL',
  elbowR: 'LowerArmR',
  legL: 'UpperLegL',
  legR: 'UpperLegR',
  kneeL: 'LowerLegL',
  kneeR: 'LowerLegR',
};

/** Material of one part of the figure, lit by the project's own lamps like everything else. */
export type PersonMaterial = (color: THREE.Color) => THREE.Material;

export function buildWorker(template: THREE.Object3D, material: PersonMaterial): Worker {
  const model = cloneSkinned(template);
  const bones: Bones = {};
  const rest = new Map<string, THREE.Quaternion>();
  const byColor = new Map<string, THREE.Material>();

  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      // The model ships with PBR materials, which in this scene would be lit by the sky fill only.
      // Every part gets a material of the project's lamps instead, coloured as the original.
      const source = mesh.material as THREE.MeshStandardMaterial;
      const color = source.color?.clone() ?? new THREE.Color('#8a8f99');
      const key = color.getHexString();
      let own = byColor.get(key);
      if (!own) {
        own = material(color);
        byColor.set(key, own);
      }
      mesh.material = own;
      // A posed skeleton no longer matches the bounding box of the rest pose.
      mesh.frustumCulled = false;
    }
    if ((object as THREE.Bone).isBone) {
      rest.set(object.name, object.quaternion.clone());
      for (const [key, name] of Object.entries(NAMES)) if (object.name === name) bones[key] = object as THREE.Bone;
    }
  });

  /** A turn of one bone about its own axes, on top of the pose it was modelled in. */
  const turn = (bone: THREE.Bone | undefined, x: number, y: number, z: number) => {
    if (!bone) return;
    const base = rest.get(bone.name);
    bone.quaternion.copy(base ?? bone.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)));
  };

  // glTF is Y-up and the worker faces +Z; the scene is Z-up with the figure facing +X.
  const up = new THREE.Group();
  up.rotation.x = Math.PI / 2;
  up.add(model);
  const turnable = new THREE.Group();
  turnable.rotation.z = Math.PI / 2;
  turnable.add(up);
  const root = new THREE.Group();
  root.add(turnable);

  // Stature is taken from the source model, whose matrices the loader has already updated: the
  // bounding box of a freshly cloned skeleton is not worth trusting until it has been posed.
  const box = new THREE.Box3().setFromObject(template);
  const height = box.max.y - box.min.y || WORKER_HEIGHT;

  return {
    root,
    height,
    pose(phase, swing) {
      // Arms hang at the sides: the shoulder bone turns a quarter turn about its own X axis.
      const step = Math.sin(phase) * swing;
      const lift = swing / 0.45;
      // Both legs turn the same way and end up in antiphase: their bones are mirrored in the model.
      turn(bones.legL, 0, 0, step);
      turn(bones.legR, 0, 0, step);
      // The knee bends on the leg that goes back, a little even when standing.
      turn(bones.kneeL, 0.05 + Math.max(0, -Math.sin(phase)) * 0.3 * lift, 0, 0);
      turn(bones.kneeR, 0.05 + Math.max(0, Math.sin(phase)) * 0.3 * lift, 0, 0);
      // Arms opposite to the legs, so the figure walks instead of skating.
      turn(bones.armL, -Math.PI / 2 + 0.06, 0, step * 0.6);
      turn(bones.armR, -Math.PI / 2 + 0.06, 0, step * 0.6);
      turn(bones.elbowL, 0, 0, -0.16);
      turn(bones.elbowR, 0, 0, -0.16);
      // A striding figure sinks: the legs spread, and the supporting one keeps its foot on the
      // ground. Without this the worker would step through the air. Standing, he just breathes.
      turnable.position.z = swing > 0.02 ? -0.45 * step * step : Math.sin(phase * 0.6) * 0.004;
    },
  };
}
