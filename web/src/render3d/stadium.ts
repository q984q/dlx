/**
 * The pitch at night in 3D. The brightness of the ground is the calculated illuminance (a light
 * map built by the same code as the numbers), so dark corners and hot spots are where the project
 * puts them. Poles, headframes and beams are schematic.
 */
import * as THREE from 'three';
import { beamAngle } from '../calc/beam';
import { createEvaluator, gridPoints } from '../calc/illuminance';
import { alongTouchline, blockerFor, CANOPY_THICKNESS, sideSign, standDepth, standTop } from '../calc/occlusion';
import { aimPoint } from '../calc/orientation';
import type { Area, Building, Decor, Grid, Project, Room, Shell, Stand } from '../model';
import { roofHeightAt, roofHeightLocal, roofIsFlat, roofOf } from '../calc/roof';
import { groundHeight, masts as mastsOf, type Mast } from '../project/edit';
import { pitchFrame } from '../project/frame';
import { short } from '../render/colormap';
import { shellTopAt } from '../dlx/acis';
import { standCorners } from '../render/drawPlan';
import { type Land, glowTexture, grainTexture, labelSprite, paintGround, paintRoom, rampTexture, random, runOff, skyTexture } from './textures';
import { LIGHT_FUNCTIONS, LIGHT_UNIFORMS, LightSet } from './lighting';
import { isSurface, type SurfaceKind, surfaceOf } from './surfaces';
import { buildWorker, type Worker } from './person';

/**
 * The ceiling as a surface: a grid whose vertices sit at the roof height. Every roof kind is the
 * same height field, so the vault curves and the hip runs to a short ridge without special cases.
 */
function roofSurface(room: Room, level: number): THREE.BufferGeometry {
  const nx = 32;
  const ny = 24;
  const geometry = new THREE.PlaneGeometry(room.length, room.width, nx, ny);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    position.setZ(i, level + roofHeightLocal(room, x, y));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The gable ends and shed wedges between the eaves and the roof: a strip along each wall from the
 * wall top up to the roof. A flat or hipped roof leaves nothing here and no mesh is made.
 */
function roofGables(room: Room, level: number, material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const n = 24;
  const eaves = level + room.height;
  const l = room.length;
  const w = room.width;
  const sides: ((t: number) => [number, number])[] = [
    (t) => [-l / 2 + t * l, -w / 2],
    (t) => [-l / 2 + t * l, w / 2],
    (t) => [-l / 2, -w / 2 + t * w],
    (t) => [l / 2, -w / 2 + t * w],
  ];
  for (const at of sides) {
    const vertices: number[] = [];
    const indices: number[] = [];
    let above = false;
    for (let i = 0; i <= n; i++) {
      const [x, y] = at(i / n);
      const top = level + roofHeightLocal(room, x, y);
      if (top > eaves + 0.005) above = true;
      vertices.push(x, y, eaves, x, y, Math.max(eaves, top));
    }
    if (!above) continue;
    for (let i = 0; i < n; i++) {
      const b0 = i * 2;
      const t0 = b0 + 1;
      const b1 = (i + 1) * 2;
      const t1 = b1 + 1;
      indices.push(b0, b1, t0, t0, b1, t1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    group.add(new THREE.Mesh(geometry, material));
  }
  return group;
}

/** Where the walking person stands and looks. */
export interface PersonView {
  x: number;
  y: number;
  /** View direction in plan, degrees from +X towards +Y. */
  azimuth: number;
  /** Above the horizon, degrees. */
  pitch: number;
  ground?: number;
  /** Stature of the figure, m: a child on the pitch is not an adult. */
  height?: number;
}

/**
 * What a click in the picture lands on. Every object of the project can be picked, not only the
 * masts: a stand, a block of a building, a ready-made model, a calculation plane.
 */
/** Registers a mesh as something a click can land on, with the object it stands for. */
type Pickable = <T extends THREE.Object3D>(object: T, pick: Pick3D) => T;

export type Pick3D =
  | { kind: 'lum'; id: number; mast: number }
  | { kind: 'mast'; id: number }
  | { kind: 'stand'; id: number }
  | { kind: 'building'; id: number }
  | { kind: 'decor'; id: string }
  | { kind: 'plane'; id: string };

export interface StadiumView {
  mode: 'photo' | 'lux';
  scaleMax: number;
  beams: boolean;
  aims: boolean;
  labels: boolean;
  selectedMast?: number;
  selectedLum?: number;
  /** Calculation surface that the false colours cover. */
  grid?: Grid;
  /**
   * In a room: show the floor under the light instead of the working plane. Walking inside needs
   * it, because the plane would cut the person at 0,8 m.
   */
  floorSurface?: boolean;
  /** The object the panels are about: it gets an outline in the picture. */
  selected?: Pick3D;
}

export type CameraPreset = 'overview' | 'stand' | 'player' | 'top';

/** `labels`: keep room for the name tags; the rest are free margins as fractions of half the picture. */
export interface Framing {
  labels?: boolean;
  side?: number;
  top?: number;
  bottom?: number;
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vWorld;
  varying float vLux;
  #include <fog_pars_vertex>
  ${LIGHT_UNIFORMS}
  ${LIGHT_FUNCTIONS}
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xy;
    // The pitch is lit at every vertex of its grid by the project's own lamps, with the same
    // photometry, distance and angle as the numbers; the grandstands cast their shadow here too.
    vLux = lightAt(world.xyz, vec3(0.0, 0.0, 1.0));
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D albedo;
  uniform sampler2D light;
  uniform sampler2D ramp;
  uniform sampler2D grain;
  uniform float exposure;
  uniform float scaleMax;
  uniform float falseColour;
  uniform float useMap;
  uniform vec2 gridCentre;
  uniform vec2 gridAx;
  uniform vec2 gridAy;
  uniform vec2 gridHalf;
  varying vec2 vUv;
  varying vec2 vWorld;
  varying float vLux;
  #include <fog_pars_fragment>
  void main() {
    vec3 surface = texture2D(albedo, vUv).rgb;
    // Lux per pixel: the shaders' own sum, or the calculated map when a scheme has more lamps than
    // the uniform arrays hold. Both are the same light, the map is just baked on the CPU.
    float lux = useMap > 0.5 ? texture2D(light, vUv).r : vLux;
    // Grain and faint patches on the grass only; lines and paving stay even.
    if (surface.g > surface.r * 1.5) {
      surface *= 0.74 + 0.36 * texture2D(grain, vWorld / 9.0).r + 0.16 * texture2D(grain, vWorld / 70.0).g;
    }
    // A camera, not a compressor: the exposure is metered on the average of the pitch, so the light
    // stays proportional — the dark corner is visibly dark, and a patch many times brighter than the
    // average burns out to white. That white IS the overexposure, and a gamma curve over everything
    // would hide it: a compressed picture reads as an evenly lit lawn, which is what it looked like.
    float e = clamp(lux * exposure, 0.0, 16.0);
    vec3 lit = surface * (vec3(0.03, 0.045, 0.08) + vec3(1.0, 0.965, 0.91) * e * 1.35);
    // A gentle shoulder keeps a smooth transition into the clipped white instead of a hard edge.
    vec3 colour = lit / (1.0 + lit * 0.35);
    if (falseColour > 0.5) {
      vec2 d = vWorld - gridCentre;
      if (abs(dot(d, gridAx)) <= gridHalf.x && abs(dot(d, gridAy)) <= gridHalf.y) {
        vec3 heat = texture2D(ramp, vec2(clamp(lux / scaleMax, 0.0, 1.0), 0.5)).rgb;
        float line = smoothstep(0.55, 0.8, surface.r);
        colour = mix(heat, vec3(0.85), line * 0.55);
      } else {
        colour *= 0.3;
      }
    }
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** A 1 × 1 black texture: the ground reads `light` only when it falls back to the calculated map. */
let blank: THREE.DataTexture | undefined;
function blankLight(): THREE.DataTexture {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array([0, 0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    blank.needsUpdate = true;
  }
  return blank;
}

interface Glow {
  sprite: THREE.Sprite;
  aim: THREE.Vector3;
  halo?: boolean;
}

interface Ground {
  key: string;
  /** The surface the ground was painted with, so a texture that arrives late can repaint it. */
  painting: { field: Area; land: Land; surface: SurfaceKind; marking?: string; room?: boolean };
  land: Land;
  nx: number;
  ny: number;
  evaluate: ReturnType<typeof createEvaluator>;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

export class Stadium {
  readonly scene = new THREE.Scene();
  private ground?: Ground;
  private readonly objects = new THREE.Group();
  private glows: Glow[] = [];
  /** Walls of an enclosed court, each with its own materials so the near one can be faded. */
  private faces: WallFace[] = [];
  /**
   * Walls of a room, each with the way it looks out. A hall is shown the way a dollhouse is: the
   * walls between the camera and the floor are taken away on every camera move, the far ones stay
   * solid. That is what makes the picture read as a room instead of a glass box.
   */
  private shell: { mesh: THREE.Mesh; at: THREE.Vector3; out: THREE.Vector3 }[] = [];
  /** The ceiling of a room and its height: it goes away only when the camera looks down on it. */
  private lid?: THREE.Mesh;
  private lidAt = 0;
  /** Meshes a click can land on, each carrying what it stands for in `userData.pick`. */
  private pickables: THREE.Object3D[] = [];
  private person?: THREE.Group;
  /** The ready-made worker the person is made of, and the model it is copied from. */
  private worker?: Worker;
  private personSource?: THREE.Object3D;
  /** Where the person stands and looks, so that the worker can take the place of the stand-in. */
  private personView?: PersonView;
  private personFirst = false;
  private shadow?: THREE.Group;
  private decor?: THREE.Group;
  /** Phase of the walk cycle and how wide the legs swing, so the figure does not slide. */
  private walkPhase = 0;
  private walkSwing = 0;
  private walkFrom = { x: 0, y: 0 };
  /** 1 / lux of a well-exposed surface. */
  private exposure = 0;
  private lit?: Project;
  /** The project's lamps as the shaders read them. */
  private readonly lights = new LightSet();
  /** A coarse calculation over the pitch, only to pick the exposure of the picture. */
  private probe?: ReturnType<typeof createEvaluator>;
  private readonly ramp = rampTexture();
  private readonly glow = glowTexture();
  private readonly grain = grainTexture();
  private readonly shared: { dispose: () => void }[];
  /** Sky and stars of a night photo; a hall gets neither and stands in a studio instead. */
  private readonly sky: THREE.Texture;
  private readonly night: THREE.Fog;
  private starField?: THREE.Points;
  /** The neutral backdrop a room is shown against. */
  private readonly studio = new THREE.Color('#141b23');

  /**
   * With `memory` the exposure is chosen once and kept there, so that edits show as brighter or
   * darker; without it every change of the light is exposed anew.
   */
  constructor(private readonly memory?: { current: number }) {
    const sky = skyTexture();
    this.sky = sky;
    this.night = new THREE.Fog('#131c33', 200, 900);
    this.scene.background = sky;
    this.scene.fog = this.night;
    this.scene.add(this.objects);
    const hemisphere = new THREE.HemisphereLight('#9db2dc', '#15181f', 1.6);
    hemisphere.position.set(0, 0, 1);
    const key = new THREE.DirectionalLight('#dfe8ff', 1.1);
    key.position.set(-1, -2, 2);
    this.scene.add(hemisphere, key);

    const stars = new Float32Array(900 * 3);
    const next = random(11);
    for (let k = 0; k < 900; k++) {
      const azimuth = next() * 2 * Math.PI;
      const elevation = Math.asin(0.06 + next() * 0.94);
      stars.set(
        [1800 * Math.cos(elevation) * Math.cos(azimuth), 1800 * Math.cos(elevation) * Math.sin(azimuth), 1800 * Math.sin(elevation)],
        3 * k,
      );
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(stars, 3));
    const starMaterial = new THREE.PointsMaterial({ color: '#cdd9ff', size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false });
    this.starField = new THREE.Points(starGeometry, starMaterial);
    this.scene.add(this.starField);
    this.shared = [sky, this.ramp, this.glow, this.grain, starGeometry, starMaterial];
  }

  static field(project: Project): Area | undefined {
    return project.field ?? project.grids[0];
  }

  update(project: Project, view: StadiumView) {
    const field = Stadium.field(project);
    if (!field) return;
    const floor = groundHeight(project);
    // In a room the calculation surface is the working plane, not the floor: the picture must show
    // the same surface the norm and the report talk about. While walking, the floor takes over.
    const level = project.room && !view.floorSurface ? project.room.plane : floor;
    const masts = mastsOf(project);
    this.backdrop(!!project.room);
    this.lights.update(project, floor);
    this.updateGround(project, field, masts, level, floor);
    this.updateUniforms(view, field);
    this.build(project, field, masts, floor, view);
  }

  private updateGround(project: Project, field: Area, masts: Mast[], level: number, floor = level) {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [
      field.center[0] + (field.ax[0] * i * field.width + field.ay[0] * j * field.height) / 2,
      field.center[1] + (field.ax[1] * i * field.width + field.ay[1] * j * field.height) / 2,
    ]);
    const seats = project.stands?.length ? standCorners(field, project.stands).flat() : [];
    const xs = [...corners.map((c) => c[0]), ...masts.map((m) => m.x), ...seats.map((c) => c[0])];
    const ys = [...corners.map((c) => c[1]), ...masts.map((m) => m.y), ...seats.map((c) => c[1])];
    // A room needs no apron of grass around it — two metres is enough to see the walls.
    const margin = project.room ? 2 : Math.max(14, Math.max(field.width, field.height) * 0.22);
    const down = (v: number) => Math.floor(v / 10) * 10;
    const up = (v: number) => Math.ceil(v / 10) * 10;
    const x0 = down(Math.min(...xs) - margin);
    const y0 = down(Math.min(...ys) - margin);
    const land: Land = { x0, y0, width: up(Math.max(...xs) + margin) - x0, height: up(Math.max(...ys) + margin) - y0 };
    // When the shaders can sum the scheme, the light is summed on the GPU and the grid only has to
    // be fine enough for the eye. A scheme with more lamps than the uniform arrays hold keeps the
    // calculated map, which is exact and costs one texture fetch.
    const fallback = this.lights.truncated;
    const cells = fallback ? (project.lums.length > 250 ? 150 : 200) : 120;
    const surface = isSurface(project.surface) ? project.surface : 'grass';
    const key = JSON.stringify([land, field.center, field.width, field.height, level, cells, fallback, project.stands ?? [], !!project.room, surface, project.marking ?? project.sport]);

    if (this.ground?.key !== key) {
      this.disposeGround();
      const step = Math.max(land.width, land.height) / cells;
      const nx = Math.ceil(land.width / step);
      const ny = Math.ceil(land.height / step);
      const area: Area = {
        name: '',
        center: [land.x0 + land.width / 2, land.y0 + land.height / 2, level],
        ax: [1, 0, 0],
        ay: [0, 1, 0],
        width: land.width,
        height: land.height,
      };
      const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        fog: true,

        uniforms: {
          ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
          ...this.lights.uniforms,
          albedo: {
            value: project.room
              ? paintRoom(field, land, project.room && surface !== 'grass' ? surface : undefined, project.marking ?? project.sport)
              : paintGround(field, land, surface, project.marking ?? project.sport),
          },
          light: { value: blankLight() },
          ramp: { value: this.ramp },
          grain: { value: this.grain },
          exposure: { value: 0 },
          scaleMax: { value: 1 },
          falseColour: { value: 0 },
          useMap: { value: 0 },
          gridCentre: { value: new THREE.Vector2() },
          gridAx: { value: new THREE.Vector2(1, 0) },
          gridAy: { value: new THREE.Vector2(0, 1) },
          gridHalf: { value: new THREE.Vector2() },
        },
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(land.width, land.height, nx, ny), material);
      mesh.position.set(area.center[0], area.center[1], level);
      this.scene.add(mesh);
      const apron = new THREE.Mesh(
        new THREE.CircleGeometry(Math.max(land.width, land.height) * 7, 64),
        new THREE.MeshBasicMaterial({ color: '#070a10' }),
      );
      apron.position.set(area.center[0], area.center[1], floor - 0.3);
      apron.name = 'apron';
      this.scene.add(apron);
      const blocker = blockerFor(field, project.stands, project.buildings);
      const evaluate = createEvaluator(gridPoints(area, nx, ny, level), [0, 0, 1], blocker);
      const plane: Area = { ...field, center: [field.center[0], field.center[1], level] };
      this.probe = createEvaluator(gridPoints(plane, 32, 24, level), [0, 0, 1], blocker);
      this.ground = { key, land, nx, ny, mesh, evaluate, painting: { field, land, surface, marking: project.marking ?? project.sport, room: !!project.room } };
      this.lit = undefined;
    }

    if (this.lit !== project) {
      const { evaluate, nx, ny, mesh } = this.ground!;
      if (fallback) {
        const values = evaluate(project.lums, project.types, project.maintenance);
        const half = new Uint16Array(values.length);
        for (let k = 0; k < values.length; k++) half[k] = THREE.DataUtils.toHalfFloat(Math.min(values[k], 60000));
        const texture = new THREE.DataTexture(half, nx, ny, THREE.RedFormat, THREE.HalfFloatType);
        texture.magFilter = texture.minFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
        const previous = mesh.material.uniforms.light.value as THREE.DataTexture | null;
        mesh.material.uniforms.light.value = texture;
        if (previous && previous !== texture && previous !== blank) previous.dispose();
        this.exposure = this.memory?.current || this.autoExposure(values, field);
      } else {
        // Exposure only: a coarse grid over the pitch is enough to know how bright to show it.
        const values = this.probe!(project.lums, project.types, project.maintenance);
        let sum = 0;
        for (let k = 0; k < values.length; k++) sum += values[k];
        this.exposure = this.memory?.current || this.exposureOf(values.length ? sum / values.length : 0);
      }
      if (this.memory) this.memory.current = this.exposure;
      this.lit = project;
    }
  }

  /**
   * Meters on the grass, but adapts only partly (as the eye does): a pitch lit to 20 lx still looks
   * dimmer than one lit to 2000 lx.
   */
  private autoExposure(values: Float64Array, field: Area): number {
    const { land, nx, ny } = this.ground!;
    let sum = 0;
    let count = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const dx = land.x0 + ((i + 0.5) * land.width) / nx - field.center[0];
        const dy = land.y0 + ((j + 0.5) * land.height) / ny - field.center[1];
        if (Math.abs(dx * field.ax[0] + dy * field.ax[1]) > field.width / 2) continue;
        if (Math.abs(dx * field.ay[0] + dy * field.ay[1]) > field.height / 2) continue;
        sum += values[j * nx + i];
        count++;
      }
    }
    if (!count) return 0;
    return this.exposureOf(sum / count);
  }

  /**
   * Metring of the picture: the average of the pitch lands on a mid-tone, and a pitch ten times
   * brighter still looks brighter, only not ten times. Everything far above that metred average
   * clips to white in the shader — that is what makes the overexposed patches visible.
   */
  private exposureOf(average: number): number {
    if (!average) return 0;
    return (0.42 * Math.min(1.6, Math.max(0.55, (average / 500) ** 0.2))) / average;
  }

  private updateUniforms(view: StadiumView, field: Area) {
    const u = this.ground!.mesh.material.uniforms;
    const area = view.grid ?? field;
    u.exposure.value = this.exposure;
    u.useMap.value = this.lights.truncated ? 1 : 0;
    this.lights.uniforms.uExposure.value = this.exposure;
    u.scaleMax.value = view.scaleMax;
    u.falseColour.value = view.mode === 'lux' ? 1 : 0;
    u.gridCentre.value.set(area.center[0], area.center[1]);
    u.gridAx.value.set(area.ax[0], area.ax[1]);
    u.gridAy.value.set(area.ay[0], area.ay[1]);
    u.gridHalf.value.set(area.width / 2, area.height / 2);
  }

  private build(project: Project, field: Area, masts: Mast[], level: number, view: StadiumView) {
    disposeChildren(this.objects, this.glow);
    this.glows = [];
    this.faces = [];
    this.shell = [];
    this.lid = undefined;
    this.pickables = [];
    const pickable = <T extends THREE.Object3D>(object: T, pick: Pick3D): T => {
      object.userData.pick = pick;
      this.pickables.push(object);
      return object;
    };
    this.addPlanePickers(project, pickable);
    if (project.room) {
      this.buildRoom(project, level, view, pickable);
      return;
    }
    const group = this.objects;
    const steel = this.lights.material({ color: '#8d98ab', emissive: '#283143' });
    const body = this.lights.material({ color: '#3b4354', emissive: '#141a26' });
    const face = new THREE.MeshBasicMaterial({ color: '#fff8e2', fog: false });
    const hot = new THREE.MeshBasicMaterial({ color: '#ff7a3d', fog: false });
    const lamp = new THREE.BoxGeometry(0.6, 0.52, 0.24);
    const types = new Map(project.types.map((t) => [t.id, t]));
    const spread = new Map(project.types.map((t) => [t.id, Math.max(4, Math.min(35, (beamAngle(t.photometry, 0) + beamAngle(t.photometry, 90)) / 4))]));
    const rays: number[] = [];

    for (const mast of masts) {
      const height = mast.z - level;
      if (project.shell && !project.shell.profile.length) {
        // Fixed to a wall: a short bracket, no pole on the pitch.
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.12), steel);
        bracket.rotation.z = Math.atan2(field.center[1] - mast.y, field.center[0] - mast.x);
        bracket.position.set(mast.x, mast.y, mast.z);
        group.add(pickable(bracket, { kind: 'mast', id: mast.id }));
      } else if (project.shell) {
        // Under a tent the floodlights hang from the shell, not from a pole standing on the grass.
        const top = shellTopAt(project.shell, mast.x, mast.y);
        if (top > mast.z + 0.05) {
          const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, top - mast.z, 6), steel);
          cable.rotation.x = Math.PI / 2;
          cable.position.set(mast.x, mast.y, (top + mast.z) / 2);
          group.add(pickable(cable, { kind: 'mast', id: mast.id }));
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.06), steel);
          plate.position.set(mast.x, mast.y, top - 0.03);
          group.add(pickable(plate, { kind: 'mast', id: mast.id }));
        }
      } else {
        const thick = Math.max(0.55, Math.min(1.5, height / 26));
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.17 * thick, 0.42 * thick, height + 0.3, 14), steel);
        pole.rotation.x = Math.PI / 2;
        pole.position.set(mast.x, mast.y, level + (height + 0.3) / 2);
        group.add(pickable(pole, { kind: 'mast', id: mast.id }));
        // A footing on the ground: from above a mast reads as a base plate, not as a loose stroke.
        const footing = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * thick, 0.72 * thick, 0.18, 14), body);
        footing.rotation.x = Math.PI / 2;
        footing.position.set(mast.x, mast.y, level + 0.09);
        group.add(pickable(footing, { kind: 'mast', id: mast.id }));
      }

      // All luminaires of a mast share one mounting point in the project; lay them out on a
      // headframe facing the pitch.
      const toPitch = new THREE.Vector3(field.center[0] - mast.x, field.center[1] - mast.y, 0).normalize();
      if (!toPitch.lengthSq()) toPitch.set(0, 1, 0);
      const side = new THREE.Vector3(-toPitch.y, toPitch.x, 0);
      const count = mast.lums.length;
      const perRow = count > 40 ? Math.min(12, Math.ceil(Math.sqrt(1.8 * count))) : Math.max(1, Math.min(8, count));
      const rows = Math.ceil(mast.lums.length / perRow);
      for (let row = 0; row < rows; row++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(perRow * 0.74 + 0.3, 0.14, 0.14), steel);
        bar.rotation.z = Math.atan2(side.y, side.x);
        bar.position.set(mast.x, mast.y, mast.z - row * 0.7);
        group.add(pickable(bar, { kind: 'mast', id: mast.id }));
      }

      const facing = new THREE.Vector3();
      const stride = Math.max(1, Math.ceil(mast.lums.length / 9));
      mast.lums.forEach((lum, k) => {
        const type = types.get(lum.typeId);
        const selected = lum.id === view.selectedLum || (view.selectedLum === undefined && mast.id === view.selectedMast);
        const [r0, r1, r2] = lum.rot.map((r) => new THREE.Vector3(...r));
        const aim = r2.clone().negate();
        facing.add(aim);
        const row = Math.floor(k / perRow);
        const inRow = row === rows - 1 ? mast.lums.length - perRow * (rows - 1) : perRow;
        const position = new THREE.Vector3(...lum.pos)
          .addScaledVector(side, ((k % perRow) - (inRow - 1) / 2) * 0.74)
          .addScaledVector(toPitch, 0.3);
        position.z -= row * 0.7;

        const box = new THREE.Mesh(lamp, [body, body, body, body, body, selected ? hot : face]);
        box.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r0, r1, r2));
        box.position.copy(position);
        group.add(pickable(box, { kind: 'lum', id: lum.id, mast: mast.id }));

        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glow,
            color: selected ? '#ffab76' : '#fff3d0',
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
            fog: false,
          }),
        );
        sprite.position.copy(position).addScaledVector(aim, 0.2);
        group.add(sprite);
        this.glows.push({ sprite, aim });

        const target = aimPoint(lum.pos, lum.rot, level + 0.05);
        if (!target) return;
        const end = new THREE.Vector3(...target);
        if (view.aims || selected) rays.push(...position.toArray(), ...target);
        if (view.beams && view.mode === 'photo' && (k % stride === 0 || lum.id === view.selectedLum)) {
          group.add(beam(position, end, type ? spread.get(type.id)! : 12, selected ? '#ff8a4a' : '#bcd0ff', selected ? 0.16 : 0.05));
        }
      });

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glow, color: '#ffe9b8', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
      );
      halo.position.set(mast.x, mast.y, mast.z - ((rows - 1) * 0.7) / 2).addScaledVector(toPitch, 1);
      group.add(halo);
      this.glows.push({ sprite: halo, aim: facing.normalize(), halo: true });

      if (view.labels) {
        const label = labelSprite(`М${mast.id + 1} · ${mast.lums.length} шт · ${short(height)} м`, mast.id === view.selectedMast);
        label.position.set(mast.x, mast.y, mast.z + 2.6);
        group.add(label);
      }
      if (mast.id === view.selectedMast) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.2, 40), new THREE.MeshBasicMaterial({ color: '#ffd166' }));
        ring.position.set(mast.x, mast.y, level + 0.06);
        group.add(ring);
      }
    }

    if (rays.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(rays, 3));
      group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#ffe39a', transparent: true, opacity: 0.28 })));
    }
    if (!project.room) group.add(goals(field, level));
    // The calculation planes are drawn even when there is only one: a click inside a plane picks
    // it, and what can be picked has to be seen. The plane the numbers are about is the bright one.
    group.add(planeFrames(project.grids, view.grid?.id));
    if (project.stands?.length) {
      group.add(grandstands(field, project.stands, level, this.lights, (mesh, index) => pickable(mesh, { kind: 'stand', id: index })));
    }
    if (project.underlay?.length) group.add(drawingLines(project.underlay, level));
    const solid = (project.buildings ?? []).map((b, index) => ({ b, index })).filter(({ b }) => b.h > 0.01);
    if (solid.length) {
      group.add(buildingBlocks(solid, level, this.lights, (mesh, index) => pickable(mesh, { kind: 'building', id: index })));
    }
    this.collectDecor();
    this.mark(view);
    if (project.shell) group.add(domeShell(project.shell, level, this.faces, this.lights));
  }

  /**
   * A room is not a pitch. Four see-through walls, a ceiling, and luminaires hanging exactly where
   * the calculation puts them: on site a metre of this model is a metre of the real room.
   */
  private buildRoom(project: Project, level: number, view: StadiumView, pickable: Pickable) {
    const room = project.room!;
    const surface = isSurface(project.surface) && project.surface !== 'grass' ? project.surface : undefined;
    const group = this.objects;
    const types = new Map(project.types.map((t) => [t.id, t]));
    const steel = this.lights.material({ color: '#9aa5b8', emissive: '#2a3344' });
    const body = this.lights.material({ color: '#3b4354', emissive: '#141a26' });
    const face = new THREE.MeshBasicMaterial({ color: '#fff8e2', fog: false });
    const hot = new THREE.MeshBasicMaterial({ color: '#ff7a3d', fog: false });
    const lamp = new THREE.BoxGeometry(0.45, 0.45, 0.14);
    const spread = new Map(
      project.types.map((t) => [t.id, Math.max(20, Math.min(120, beamAngle(t.photometry, 0) + beamAngle(t.photometry, 90)))]),
    );
    const rays: number[] = [];

    // Walls and ceiling are solid. The room is shown the way a dollhouse is: the walls between the
    // camera and the floor are taken away on every camera move (see follow), the far ones stay. A
    // see-through box with stars behind it is not what a client is shown.
    const wall = this.lights.material({ color: '#cfccc4', emissive: '#1d222a', side: THREE.DoubleSide });
    const thickness = 0.3;
    const half = { x: room.length / 2 + thickness / 2, y: room.width / 2 + thickness / 2 };
    const sides: { size: [number, number]; at: [number, number]; out: [number, number] }[] = [
      { size: [room.length + thickness, thickness], at: [0, -half.y], out: [0, -1] },
      { size: [room.length + thickness, thickness], at: [0, half.y], out: [0, 1] },
      { size: [thickness, room.width + thickness], at: [-half.x, 0], out: [-1, 0] },
      { size: [thickness, room.width + thickness], at: [half.x, 0], out: [1, 0] },
    ];
    // Two metres per cell: the light is summed per vertex of the wall, and one quad would smear it.
    const cells = (m: number) => Math.max(2, Math.round(m / 2));
    this.shell = [];
    for (const { size: [sx, sy], at: [x, y], out } of sides) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, room.height, cells(sx), 1, cells(room.height)), wall);
      mesh.position.set(x, y, level + room.height / 2);
      group.add(mesh);
      this.shell.push({ mesh, at: new THREE.Vector3(x, y, level), out: new THREE.Vector3(out[0], out[1], 0) });
    }
    // The outline of the volume: with a wall taken away the room still reads as a room.
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(room.length, room.width, room.height)),
      new THREE.LineBasicMaterial({ color: '#9fc4e6', transparent: true, opacity: 0.35, fog: false }),
    );
    outline.position.set(0, 0, level + room.height / 2);
    group.add(outline);
    // The floor itself, visible only while the calculation surface hangs above it on the working
    // plane. A hall with the plane on the floor (ice, parquet) shows the lit floor instead: the
    // painted surface would otherwise be covered by a flat slab.
    if (room.plane > 0.001) {
      const floorSlab = new THREE.Mesh(
        // Divided into cells: the light is summed per vertex, and a single quad would smear it.
        new THREE.PlaneGeometry(room.length, room.width, 32, 24),
        this.lights.material({ color: surface ? surfaceOf(surface).base : '#3b4149', emissive: '#0a0f16' }),
      );
      floorSlab.position.set(0, 0, level + 0.004);
      floorSlab.name = 'room-floor';
      group.add(floorSlab);
    }
    const pitched = !roofIsFlat(roofOf(room));
    const ceiling = new THREE.Mesh(
      pitched ? roofSurface(room, level) : new THREE.PlaneGeometry(room.length, room.width, 32, 24),
      this.lights.material({ color: '#b9b5ad', emissive: '#1b2027', side: THREE.DoubleSide }),
    );
    if (!pitched) ceiling.position.set(0, 0, level + room.height);
    group.add(ceiling);
    this.lid = ceiling;
    this.lidAt = level + room.height;
    // Above the eaves a pitched roof leaves triangles and wedges: the walls must reach it.
    if (pitched) group.add(roofGables(room, level, wall));

    // The working plane: the floor is what the light falls on, this is what the norm checks.
    const plane = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(room.length, room.width)),
      new THREE.LineBasicMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.75 }),
    );
    plane.position.set(0, 0, level + room.plane + 0.006);
    group.add(plane);

    for (const lum of project.lums) {
      const type = types.get(lum.typeId);
      const selected = lum.id === view.selectedLum || lum.poleId === view.selectedMast;
      const [r0, r1, r2] = lum.rot.map((r) => new THREE.Vector3(...r));
      const aim = r2.clone().negate();
      const position = new THREE.Vector3(...lum.pos);
      const box = new THREE.Mesh(lamp, [body, body, body, body, body, selected ? hot : face]);
      box.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r0, r1, r2));
      box.position.copy(position);
      group.add(pickable(box, { kind: 'lum', id: lum.id, mast: lum.poleId }));

      // A pendant rod up to the ceiling: that is how a room luminaire is actually mounted.
      const drop = level + roofHeightAt(room, position.x, position.y) - position.z;
      if (drop > 0.06) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, drop, 6), steel);
        rod.rotation.x = Math.PI / 2;
        rod.position.set(position.x, position.y, position.z + drop / 2);
        group.add(rod);
      }

      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glow, color: selected ? '#ffab76' : '#fff3d0', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
      );
      sprite.position.copy(position).addScaledVector(aim, 0.12);
      group.add(sprite);
      this.glows.push({ sprite, aim });

      const target = aimPoint(lum.pos, lum.rot, level + 0.02);
      if (!target) continue;
      const end = new THREE.Vector3(...target);
      if (view.aims || selected) rays.push(...position.toArray(), ...target);
      // In a hall only the chosen luminaire throws a beam: forty overlapping cones would fill the room
      // with a blue haze instead of showing the light.
      if (view.beams && view.mode === 'photo' && type && selected) {
        group.add(beam(position, end, spread.get(type.id) ?? 60, '#ff8a4a', 0.16));
      }
    }

    if (rays.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(rays, 3));
      group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#ffe39a', transparent: true, opacity: 0.3 })));
    }
    if (project.underlay?.length) group.add(drawingLines(project.underlay, level));
    // The calculation planes are drawn even when there is only one: a click inside a plane picks
    // it, and what can be picked has to be seen. The plane the numbers are about is the bright one.
    group.add(planeFrames(project.grids, view.grid?.id));
    this.collectDecor();
    this.mark(view);
  }

  /**
   * A ready-made worker for the person on the pitch — a real character with hard hat and vest
   * instead of a figure of boxes. Until the model arrives a stand-in of boxes is used, and if it
   * never arrives the stand-in stays: the person is a help, not the point of the picture.
   */
  setPersonModel(source: THREE.Object3D) {
    this.personSource = source;
    if (this.person) {
      this.scene.remove(this.person);
      this.person = undefined;
      this.worker = undefined;
    }
    // The person may already be standing on the pitch: put the worker in the same place at once.
    if (this.personView) this.setPerson(this.personView, this.personFirst);
  }

  /** Gives up the worker and stands the figure of boxes back on the pitch: the picture still holds. */
  dropWorker() {
    if (!this.worker) return;
    this.personSource = undefined;
    if (this.person) this.scene.remove(this.person);
    this.person = undefined;
    this.worker = undefined;
    if (this.personView) this.setPerson(this.personView, this.personFirst);
  }

  /**
   * A person on the pitch: the eye height is 1.6 m, the figure is a worker 1,75–1,86 m tall, so
   * that it reads at night from any distance and shows what the lamps do to a person.
   */
  setPerson(viewer: PersonView | null, firstPerson = false) {
    if (!viewer) {
      if (this.person) this.person.visible = false;
      return;
    }
    this.personView = viewer;
    this.personFirst = firstPerson;
    this.person ??= this.makePerson();
    if (!this.person.parent) this.scene.add(this.person);
    this.person.visible = !firstPerson;
    this.person.position.set(viewer.x, viewer.y, viewer.ground ?? 0);
    // The figure is modelled life-size; a child is scaled down with the eye height.
    this.person.scale.setScalar(viewer.height ? viewer.height / (this.worker?.height ?? 1.75) : 1);
    // The figure is modelled facing +X; azimuth is measured from +X towards +Y.
    this.person.rotation.z = (viewer.azimuth * Math.PI) / 180;
    // Legs and arms swing with the distance covered, so walking looks like walking.
    const moved = Math.hypot(viewer.x - this.walkFrom.x, viewer.y - this.walkFrom.y);
    this.walkFrom = { x: viewer.x, y: viewer.y };
    this.walkPhase += moved * 4.4;
    this.walkSwing = moved > 0.004 ? 0.36 : Math.max(0, this.walkSwing - 0.06);
    if (this.worker) {
      this.worker.pose(this.walkPhase, this.walkSwing);
      return;
    }
    const limbs = this.person.userData.limbs as { legL: THREE.Object3D; legR: THREE.Object3D; armL: THREE.Object3D; armR: THREE.Object3D } | undefined;
    if (limbs) {
      const swing = Math.sin(this.walkPhase) * this.walkSwing;
      limbs.legL.rotation.y = swing;
      limbs.legR.rotation.y = -swing;
      limbs.armL.rotation.y = -swing * 0.6;
      limbs.armR.rotation.y = swing * 0.6;
    }
  }

  /** The worker if its model is loaded, otherwise the stand-in figure of boxes. */
  private makePerson(): THREE.Group {
    if (!this.personSource) return personFigure(this.lights);
    this.worker = buildWorker(this.personSource, (color) =>
      // Night fill of the worker parts, so the vest and the face keep their colour in the dark.
      this.lights.material({ color, emissive: color.clone().multiplyScalar(0.35), skinned: true }),
    );
    const group = this.worker.root;
    group.add(footDisc());
    return group;
  }

  /**
   * Ready-made models (glTF) standing on the site: a grandstand, a floodlight tower, a screen.
   * They are decoration with real metres: the numbers come from the photometry of the floodlights,
   * and a model only enters the calculation as a shadow when the object is also given as a building.
   */
  setDecor(items: { decor: Decor; object: THREE.Object3D }[]) {
    const group = (this.decor ??= new THREE.Group());
    group.name = 'decor';
    if (!group.parent) this.scene.add(group);
    // Copies share geometry and materials with the cached source model, so they are just dropped.
    for (const child of [...group.children]) group.remove(child);
    for (const { decor, object } of items) {
      const pivot = new THREE.Group();
      // glTF is Y-up with metres; the scene is Z-up, so the model is stood on its feet first.
      object.rotation.x = Math.PI / 2;
      object.position.set(0, 0, 0);
      pivot.add(object);
      pivot.position.set(decor.x, decor.y, decor.level ?? 0);
      pivot.rotation.z = (decor.angle * Math.PI) / 180;
      pivot.scale.setScalar(decor.scale || 1);
      // A model is picked by its own meshes: a click on a stand model selects that model.
      pivot.userData.pick = { kind: 'decor', id: decor.id };
      group.add(pivot);
    }
    this.collectDecor();
  }

  /**
   * The shadow of the person on the ground: one outline per lamp that lights them, so the picture
   * shows where the light comes from — a long shadow under a low floodlight, a pool under one
   * straight overhead.
   */
  setShadow(shadows: { points: [number, number][]; strength: number }[] | null, ground = 0) {
    const group = (this.shadow ??= new THREE.Group());
    if (!group.parent) this.scene.add(group);
    disposeChildren(group, this.glow);
    if (!shadows) return;
    shadows.forEach((s, k) => {
      if (s.points.length < 3) return;
      const shape = new THREE.Shape(s.points.map(([x, y]) => new THREE.Vector2(x, y)));
      const mesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({
          color: '#04070d',
          transparent: true,
          opacity: Math.min(0.6, 0.14 + 0.5 * s.strength),
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      mesh.position.z = ground + 0.012 + k * 0.002;
      group.add(mesh);
    });
  }

  /**
   * Walls between the camera and the pitch would hide the field, so they go see-through while the
   * far ones stay solid. Called on every camera move.
   */
  follow(camera: THREE.Camera) {
    for (const face of this.faces) {
      const outside =
        (camera.position.x - face.at.x) * face.out.x +
          (camera.position.y - face.at.y) * face.out.y +
          (camera.position.z - face.at.z) * face.out.z >
        0;
      if (outside === face.near) continue;
      face.near = outside;
      // Panels and glass of a near wall go away almost entirely, its frame stays as an outline.
      face.materials.forEach((material, k) => {
        // Panels and glass go almost invisible, the frame of the wall stays as an outline.
        const frame = k === 1;
        material.transparent = outside;
        material.opacity = outside ? (frame ? 0.35 : 0.06) : 1;
        material.depthWrite = !outside;
        // The lit materials keep their alpha in a uniform, so the fade reaches the shader too.
        const uniforms = (material as THREE.ShaderMaterial).uniforms;
        if (uniforms?.uOpacity) uniforms.uOpacity.value = material.opacity;
        material.needsUpdate = true;
      });
    }
    // The room: a wall between the camera and the floor is taken away, the rest stay solid. The
    // ceiling goes only when the camera looks down from above it.
    for (const wall of this.shell) {
      wall.mesh.visible =
        (camera.position.x - wall.at.x) * wall.out.x + (camera.position.y - wall.at.y) * wall.out.y <= 0.02;
    }
    if (this.lid) this.lid.visible = camera.position.z <= this.lidAt + 0.05;
  }

  /**
   * An invisible rectangle over every calculation plane, so that a click on the ground selects the
   * plane that is judged there. It is not drawn (opacity 0), only hit by the ray.
   */
  private addPlanePickers(project: Project, pickable: Pickable) {
    const invisible = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    for (const grid of project.grids) {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(grid.width, grid.height), invisible);
      quad.position.set(grid.center[0], grid.center[1], grid.center[2] + 0.02);
      quad.rotation.z = Math.atan2(grid.ax[1], grid.ax[0]);
      this.objects.add(pickable(quad, { kind: 'plane', id: grid.id }));
    }
  }

  /** Ready-made models are loaded after the scene is built: their meshes join the pick list. */
  private collectDecor() {
    this.decor?.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && object.userData.pick) this.pickables.push(object);
    });
  }

  /** An outline around the chosen object, so that a click in the picture shows what it picked. */
  private mark(view: StadiumView) {
    const selected = view.selected;
    if (!selected) return;
    const box = new THREE.Box3();
    let found = false;
    for (const mesh of this.pickables) {
      const pick = mesh.userData.pick as Pick3D | undefined;
      if (!pick || pick.kind !== selected.kind || String(pick.id) !== String(selected.id)) continue;
      box.expandByObject(mesh);
      found = true;
    }
    if (!found || box.isEmpty()) return;
    const helper = new THREE.Box3Helper(box, new THREE.Color('#ffd166'));
    const line = helper.material as THREE.LineBasicMaterial;
    line.transparent = true;
    line.opacity = 0.9;
    line.depthTest = false;
    this.objects.add(helper);
  }

  /**
   * What the pointer is over, in the picture: a lamp, a mast, a stand, a building, a model or a
   * plane. The meshes carry their own answer (see `userData.pick`), so a click selects the object
   * the user sees instead of guessing from the model.
   */
  pickAt(camera: THREE.Camera, ndc: THREE.Vector2): Pick3D | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    for (const hit of ray.intersectObjects(this.pickables, false)) {
      const pick = hit.object.userData.pick as Pick3D | undefined;
      if (pick) return pick;
    }
    return null;
  }

  /**
   * A hall is not under the sky. Stars behind the ceiling and a night fog in the room are what made a
   * glass box out of a gym, so a room is shown against a plain studio backdrop.
   */
  private backdrop(room: boolean) {
    this.scene.background = room ? this.studio : this.sky;
    this.scene.fog = room ? null : this.night;
    if (this.starField) this.starField.visible = !room;
  }

  /** Lamps glare more the closer the camera is to their beam. */
  glare(camera: THREE.Camera) {
    const toCamera = new THREE.Vector3();
    for (const { sprite, aim, halo } of this.glows) {
      toCamera.subVectors(camera.position, sprite.position).normalize();
      const f = Math.max(0, aim.dot(toCamera));
      sprite.material.opacity = halo ? 0.1 + 0.3 * f ** 4 : 0.16 + 0.7 * f ** 3;
      sprite.scale.setScalar(halo ? 9 + 16 * f ** 6 : 1.3 + 2.8 * f ** 8);
    }
  }

  /** Points the camera so that the preset's subject fits the picture. */
  frame(camera: THREE.PerspectiveCamera, target: THREE.Vector3, preset: CameraPreset, project: Project, framing: Framing = {}) {
    // The default top margin leaves room for the toolbar of the interactive view.
    const { labels = true, side = 0.04, top = 0.17, bottom = 0.08 } = framing;
    const field = Stadium.field(project);
    if (!field) return;
    const long = field.width >= field.height;
    const ax = new THREE.Vector3(...(long ? field.ax : field.ay));
    const ay = new THREE.Vector3(...(long ? field.ay : field.ax));
    const length = Math.max(field.width, field.height);
    const width = Math.min(field.width, field.height);
    const masts = mastsOf(project);
    const level = groundHeight(project);
    if (project.room) {
      // A room is shown as a room: fit its eight corners into the picture, no pitch margins.
      const room = project.room;
      target.set(level * 0 + 0, 0, level + room.height * 0.42);
      const anchors = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([i, j]) => [
        { p: new THREE.Vector3((i * room.length) / 2, (j * room.width) / 2, level) },
        { p: new THREE.Vector3((i * room.length) / 2, (j * room.width) / 2, level + room.height) },
      ]);
      if (preset === 'player') {
        camera.fov = 68;
        camera.position.set(-room.length * 0.35, -room.width * 0.3, level + 1.7);
        target.set(room.length * 0.3, room.width * 0.18, level + 1.2);
      } else if (preset === 'top') {
        // Straight down over the floor: the rink or the court must fit the picture whole. The tiny
        // tilt keeps the view matrix from degenerating when the camera looks along its own up axis.
        camera.fov = 34;
        target.set(0, 0, level);
        fit(camera, target, new THREE.Vector3(0, -0.01, 1).normalize(), anchors, { side, top, bottom });
      } else {
        // From just above the ceiling, three quarters of the way round: the walls the camera faces are
        // taken away (see follow) and the roof is off, so the hall reads as a model of itself — the
        // picture a client is shown, not a glass box with stars behind it.
        camera.fov = 38;
        const from = new THREE.Vector3(-room.length * 0.35, -(room.width * 0.75 + room.height * 0.5), room.height * 1.15);
        fit(camera, target, from, anchors, { side, top, bottom });
      }
      camera.updateProjectionMatrix();
      camera.lookAt(target);
      return;
    }
    const mastHeight = masts.length ? Math.max(...masts.map((m) => m.z - level)) : length * 0.2;
    const centre = new THREE.Vector3(field.center[0], field.center[1], level);
    const place = (u: number, v: number, z: number) =>
      centre.clone().addScaledVector(ax, u).addScaledVector(ay, v).setZ(level + z);
    const reach = runOff(length);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ p: place(i * (length / 2 + reach), j * (width / 2 + reach), 0) }));
    // Half the width of a name tag (see labelSprite), relative to half the width of the picture.
    const tag = () => (labels ? 0.067 / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) : side);
    const tops = (which: Mast[]) => which.map((m) => ({ p: new THREE.Vector3(m.x, m.y, m.z + 3), mx: Math.max(side, tag()) }));
    const stands = project.stands ?? [];
    // Ready-made models stand where the project puts them, so the picture has to reach them too.
    const decorPoints = (project.decor ?? []).flatMap((d) => [
      { p: new THREE.Vector3(d.x, d.y, level + (d.level ?? 0)) },
      { p: new THREE.Vector3(d.x, d.y, level + (d.level ?? 0) + 12 * (d.scale || 1)) },
    ]);
    const standPoints = stands.length
      ? standCorners(field, stands).flatMap((c, k) => c.map(([x, y]) => ({ p: new THREE.Vector3(x, y, level + (stands[k].roof ?? standTop(stands[k]))) })))
      : [];

    if (preset === 'overview') {
      // From the middle of a long side, so that no mast stands in front of the pitch.
      camera.fov = 40;
      const from = place(-length * 0.16, -(width * 1.34 + mastHeight), length * 0.5 + mastHeight);
      target.copy(place(0, 0, mastHeight * 0.14));
      const bases = masts.map((m) => ({ p: new THREE.Vector3(m.x, m.y, level) }));
      fit(camera, target, from.sub(target), [...corners, ...bases, ...tops(masts), ...standPoints, ...decorPoints], { side, top, bottom });
    } else if (preset === 'stand') {
      // A seat in the stand on the near side, under its canopy; without one, a spot behind the line.
      const near = stands.find((s, k) => {
        const c = standCorners(field, [stands[k]])[0];
        return alongTouchline(s) && (c[0][0] - centre.x) * ay.x + (c[0][1] - centre.y) * ay.y < 0;
      });
      const seat = near
        ? { u: -length * 0.08, v: -(width / 2 + near.distance + 0.7 * standDepth(near)), z: near.front + 0.7 * near.rows * near.rise + 1.2 }
        : { u: -length * 0.08, v: -(width / 2 + length * 0.22), z: length * 0.14 };
      camera.position.copy(place(seat.u, seat.v, seat.z));
      // Turn towards the middle of the masts across the pitch.
      const far = masts
        .map((m) => ({ m, u: (m.x - centre.x) * ax.x + (m.y - centre.y) * ax.y, v: (m.x - centre.x) * ay.x + (m.y - centre.y) * ay.y }))
        .filter((f) => f.v >= 0);
      const angles = far.map((f) => Math.atan2(f.u - seat.u, f.v - seat.v));
      const ahead = width * 0.08 - seat.v;
      const u = far.length > 1 ? seat.u + ahead * Math.tan((Math.min(...angles) + Math.max(...angles)) / 2) : 0;
      target.copy(place(u, width * 0.08, mastHeight * 0.14));
      // Stay in the seat and widen the lens until those masts are in the picture.
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const toCamera = camera.matrixWorldInverse;
      let tan = Math.tan((25 * Math.PI) / 180);
      for (const { m: mast } of far) {
        const p = new THREE.Vector3(mast.x, mast.y, mast.z + 3);
        p.applyMatrix4(toCamera);
        if (p.z < 0) tan = Math.max(tan, Math.abs(p.x) / (-p.z * camera.aspect * 0.86), p.y / (-p.z * 0.82));
      }
      camera.fov = Math.min(72, (Math.atan(tan) * 360) / Math.PI);
    } else if (preset === 'player') {
      camera.fov = 68;
      camera.position.copy(place(-length * 0.16, -width * 0.14, 1.75));
      target.copy(place(length * 0.4, width * 0.06, mastHeight * 0.3));
    } else {
      camera.fov = 36;
      target.copy(centre);
      // Almost straight down; the slight tilt keeps the pitch's long side horizontal.
      const down = new THREE.Vector3(0, 0, 1).addScaledVector(ay, -0.01);
      fit(camera, target, down, [...corners, ...tops(masts), ...standPoints, ...decorPoints], { side, top, bottom });
    }
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  }

  /**
   * Repaints the ground after a texture tile has arrived. The scene is usable before that — it is
   * painted with flat surface colours — but the picture should not stay flat once the tiles are here.
   */
  refreshSurfaces() {
    const ground = this.ground;
    if (!ground) return;
    const { field, land, surface, marking, room } = ground.painting;
    const material = ground.mesh.material;
    const previous = material.uniforms.albedo.value as THREE.Texture | null;
    material.uniforms.albedo.value = room ? paintRoom(field, land, surface, marking) : paintGround(field, land, surface, marking);
    previous?.dispose();
    material.needsUpdate = true;
  }

  private disposeGround() {
    if (!this.ground) return;
    const { mesh } = this.ground;
    (mesh.material.uniforms.albedo.value as THREE.Texture).dispose();
    if (mesh.material.uniforms.useMap.value > 0.5) (mesh.material.uniforms.light.value as THREE.Texture | null)?.dispose();
    mesh.material.dispose();
    mesh.geometry.dispose();
    this.scene.remove(mesh);
    const apron = this.scene.getObjectByName('apron') as THREE.Mesh | undefined;
    if (apron) {
      apron.geometry.dispose();
      (apron.material as THREE.Material).dispose();
      this.scene.remove(apron);
    }
    this.ground = undefined;
  }

  dispose() {
    this.disposeGround();
    disposeChildren(this.objects, this.glow);
    this.shared.forEach((s) => s.dispose());
    this.lights.dispose();
  }
}

/**
 * Puts the camera as close as possible along `direction` with every anchor in the picture, and
 * slides the target to centre them. Room is kept for the toolbar above and the caption below.
 */
function fit(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  direction: THREE.Vector3,
  anchors: { p: THREE.Vector3; mx?: number }[],
  { side, top, bottom }: { side: number; top: number; bottom: number },
) {
  const tanV = Math.tan((camera.fov * Math.PI) / 360);
  const tanH = tanV * camera.aspect;
  const back = direction.clone().normalize();
  const forward = back.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  const q = new THREE.Vector3();
  let distance = 0;
  for (let pass = 0; pass < 6; pass++) {
    distance = 4;
    for (const { p, mx = side } of anchors) {
      q.subVectors(p, target);
      const depth = q.dot(forward);
      const x = Math.abs(q.dot(right)) / (tanH * Math.max(0.3, 1 - mx));
      const y = q.dot(up);
      distance = Math.max(distance, x - depth, y / (tanV * (1 - top)) - depth, -y / (tanV * (1 - bottom)) - depth);
    }
    if (pass === 5) break;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { p, mx = side } of anchors) {
      q.subVectors(p, target);
      const z = q.dot(forward) + distance;
      const x = q.dot(right) / (z * tanH);
      const y = q.dot(up) / (z * tanV);
      [x0, x1, y0, y1] = [Math.min(x0, x - mx), Math.max(x1, x + mx), Math.min(y0, y - bottom), Math.max(y1, y + top)];
    }
    target.addScaledVector(right, ((x0 + x1) / 2) * distance * tanH).addScaledVector(up, ((y0 + y1) / 2) * distance * tanV);
  }
  camera.position.copy(target).addScaledVector(back, distance);
}

/**
 * The beam in the air: a cone whose haze is thickest where the eye looks along its wall and thin
 * where it looks straight through, fading out with the distance from the lamp. Additive, no depth
 * write, so overlapping beams add up as light does and nothing of the scene is hidden.
 */
const BEAM_VERTEX = /* glsl */ `
  varying float vAlong;
  varying vec3 vNormalView;
  void main() {
    vAlong = 1.0 - uv.y;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uOpacity;
  varying float vAlong;
  varying vec3 vNormalView;
  void main() {
    // The wall of the cone seen edge-on carries the most haze; the middle of the cone the least.
    float edge = 1.0 - abs(normalize(vNormalView).z);
    float fade = pow(max(0.0, 1.0 - vAlong), 1.7);
    float a = uOpacity * fade * (0.3 + 0.7 * smoothstep(0.05, 0.9, edge));
    gl_FragColor = vec4(uColour, a);
  }
`;

/** A faint cone of light from a lamp towards its aim point. */
function beam(from: THREE.Vector3, to: THREE.Vector3, halfAngle: number, colour: string, opacity: number) {
  const length = from.distanceTo(to);
  const geometry = new THREE.ConeGeometry(length * Math.tan((halfAngle * Math.PI) / 180), length, 28, 12, true);
  geometry.translate(0, -length / 2, 0);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: BEAM_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      uniforms: { uColour: { value: new THREE.Color(colour) }, uOpacity: { value: opacity } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  mesh.position.copy(from);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
  return mesh;
}

/**
 * Outlines of the calculation planes the numbers are not shown on: a project can carry several,
 * and the picture should say where they lie and how high they hang.
 */
function planeFrames(grids: Grid[], selected?: string): THREE.Group {
  const group = new THREE.Group();
  const points: number[] = [];
  const accent: number[] = [];
  for (const g of grids) {
    const into = g.id === selected ? accent : points;
    const at = (u: number, v: number) => [
      g.center[0] + g.ax[0] * u + g.ay[0] * v,
      g.center[1] + g.ax[1] * u + g.ay[1] * v,
      g.center[2] + 0.06,
    ];
    const corners = [
      at(-g.width / 2, -g.height / 2),
      at(g.width / 2, -g.height / 2),
      at(g.width / 2, g.height / 2),
      at(-g.width / 2, g.height / 2),
    ];
    for (let k = 0; k < 4; k++) into.push(...corners[k], ...corners[(k + 1) % 4]);
    // A short post down to the ground, so a plane 0,8 m up does not look like one on the grass.
    const [x, y] = at(-g.width / 2, -g.height / 2);
    into.push(x, y, g.center[2] + 0.06, x, y, g.center[2] - 0.02);
  }
  const line = (list: number[], colour: string, opacity: number) => {
    if (!list.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity })));
  };
  // The plane the numbers are about is the bright one; the rest are there for context.
  line(points, '#8fc0ff', 0.5);
  line(accent, '#ffd166', 0.9);
  // A faint sheet inside the frame: a bare outline disappears against a lit floor.
  for (const g of grids) {
    const selectedPlane = g.id === selected;
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(g.width, g.height),
      new THREE.MeshBasicMaterial({
        color: selectedPlane ? '#ffd166' : '#8fc0ff',
        transparent: true,
        opacity: selectedPlane ? 0.16 : 0.07,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    sheet.rotation.z = Math.atan2(g.ax[1], g.ax[0]);
    sheet.position.set(g.center[0], g.center[1], g.center[2] + 0.07);
    group.add(sheet);
  }
  return group;
}

/** Goals with nets and corner flags. */
function goals(field: Area, level: number) {
  const group = new THREE.Group();
  const long = field.width >= field.height;
  const [ax, ay] = long ? [field.ax, field.ay] : [field.ay, field.ax];
  const length = Math.max(field.width, field.height);
  const width = Math.min(field.width, field.height);
  const full = length >= 60;
  const [half, height, depth] = full ? [3.66, 2.44, 2] : [1.5, 2, 1];
  const at = (u: number, v: number, z: number) =>
    new THREE.Vector3(field.center[0] + ax[0] * u + ay[0] * v, field.center[1] + ax[1] * u + ay[1] * v, level + z);
  const white = new THREE.MeshBasicMaterial({ color: '#e6ecf5' });
  const post = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 8), white);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(mesh);
  };
  const net: number[] = [];
  const line = (a: THREE.Vector3, b: THREE.Vector3) => net.push(...a.toArray(), ...b.toArray());
  for (const end of [-1, 1]) {
    const front = (end * length) / 2;
    const back = front + end * depth;
    post(at(front, -half, 0), at(front, -half, height), 0.08);
    post(at(front, half, 0), at(front, half, height), 0.08);
    post(at(front, -half, height), at(front, half, height), 0.08);
    for (let k = 0; k <= 16; k++) {
      const v = -half + (k * 2 * half) / 16;
      line(at(front, v, height), at(back, v, height * 0.75));
      line(at(back, v, height * 0.75), at(back, v, 0));
    }
    for (let k = 0; k <= 5; k++) {
      const z = (k * height * 0.75) / 5;
      line(at(back, -half, z), at(back, half, z));
      line(at(front, -half, (k * height) / 5), at(back, -half, z));
      line(at(front, half, (k * height) / 5), at(back, half, z));
    }
  }
  const flag = new THREE.MeshBasicMaterial({ color: '#ffd166', side: THREE.DoubleSide });
  for (const u of [-1, 1]) {
    for (const v of [-1, 1]) {
      const corner = at((u * length) / 2, (v * width) / 2, 0);
      const top = corner.clone().setZ(level + 1.5);
      post(corner, top, 0.03);
      const cloth = new THREE.BufferGeometry().setFromPoints([top, top.clone().setZ(level + 1.15), at((u * length) / 2 - u * 0.5, (v * width) / 2, 1.33)]);
      group.add(new THREE.Mesh(cloth, flag));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(net, 3));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#cfd8e8', transparent: true, opacity: 0.35 })));
  return group;
}

/** Frees everything built per update; the shared glow texture stays. */
function disposeChildren(group: THREE.Group, keep: THREE.Texture) {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // Sprites share one geometry inside three.js, so it is left alone.
    if (!(o instanceof THREE.Sprite)) mesh.geometry?.dispose();
    for (const material of [mesh.material].flat()) {
      if (!material) continue;
      const map = (material as THREE.SpriteMaterial).map;
      if (map && map !== keep) map.dispose();
      material.dispose();
    }
  });
  group.clear();
}

/** Grandstands as stepped seating with a canopy: the same solids that cast the shadows. */
function grandstands(field: Area, list: Stand[], level: number, lights: LightSet, pick: (mesh: THREE.Object3D, index: number) => void): THREE.Group {
  const frame = pitchFrame(field);
  const group = new THREE.Group();
  const concrete = lights.material({ color: '#596277', emissive: '#1b2434' });
  const seats = ['#2c4c96', '#3b62b4'].map((color) => lights.material({ color, emissive: '#0c1730' }));
  // Slightly see-through, so that the canopy of the near stand does not hide the touchline.
  const canopy = lights.material({ color: '#8b96ad', emissive: '#10162a', transparent: true, opacity: 0.62 });
  const steel = lights.material({ color: '#8d98ab', emissive: '#283143' });
  list.forEach((s, index) => {
    const picked = (mesh: THREE.Object3D) => pick(mesh, index);
    const along = alongTouchline(s);
    const [tx, ty] = along ? frame.eu : frame.ev;
    const [ox, oy] = (along ? frame.ev : frame.eu).map((v) => v * sideSign(s));
    const offset = (along ? frame.width : frame.length) / 2 + s.distance;
    const angle = Math.atan2(ty, tx);
    /** `a` along the stand, `b` back from the first row, `z` above ground. */
    const box = (w: number, d: number, h: number, material: THREE.Material | THREE.Material[], a: number, b: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), material);
      mesh.rotation.z = angle;
      mesh.position.set(field.center[0] + tx * a + ox * (offset + b), field.center[1] + ty * a + oy * (offset + b), level + z);
      picked(mesh);
      group.add(mesh);
    };
    for (let row = 0; row < s.rows; row++) {
      const height = s.front + (row + 0.5) * s.rise;
      const top = seats[row % 2];
      box(s.length, s.rowDepth, height, [concrete, concrete, concrete, concrete, top, concrete], 0, (row + 0.5) * s.rowDepth, height / 2);
    }
    if (s.roof === undefined) return;
    const depth = standDepth(s);
    box(s.length, depth, CANOPY_THICKNESS, canopy, 0, depth / 2, s.roof + CANOPY_THICKNESS / 2);
    const columns = Math.max(2, Math.round(s.length / 12) + 1);
    for (let k = 0; k < columns; k++) {
      box(0.25, 0.25, s.roof, steel, -s.length / 2 + 0.2 + (k * (s.length - 0.4)) / (columns - 1), depth - 0.2, s.roof / 2);
    }
  });
  return group;
}

/** Buildings and other blocks from the drawing, as plain grey prisms. */
function buildingBlocks(
  list: { b: Building; index: number }[],
  level: number,
  lights: LightSet,
  pick: (mesh: THREE.Object3D, index: number) => void,
): THREE.Group {
  const group = new THREE.Group();
  const wall = lights.material({ color: '#3a4356', emissive: '#0c121c' });
  const top = lights.material({ color: '#4b556c', emissive: '#1c2432' });
  for (const { b, index } of list) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.d, b.h), [wall, wall, wall, wall, top, wall]);
    mesh.rotation.z = b.angle;
    mesh.position.set(b.x, b.y, level + b.h / 2);
    pick(mesh, index);
    group.add(mesh);
  }
  return group;
}

/**
 * The tent or dome the pitch stands in, lofted through the silhouette that was read from the
 * drawing. It is drawn see-through: the point is to show the enclosure, not to hide the field.
 */
function domeShell(shell: Shell, level: number, faces: WallFace[], lights: LightSet): THREE.Group {
  const group = new THREE.Group();
  // Walls around a school court: straight, maybe with windows, and sometimes a lid on top.
  if (!shell.profile.length) return walls(shell, level, faces, lights);
  const rings = 16;
  const around = 72;
  // A tent is a cushion, not an ellipse: a superellipse in plan reads much closer to the real shell.
  const power = 2 / 3.1;
  const shape = (t: number) => {
    const k = Math.min(shell.profile.length - 1, Math.max(0, t * shell.profile.length - 0.5));
    const lo = shell.profile[Math.floor(k)];
    const hi = shell.profile[Math.min(shell.profile.length - 1, Math.ceil(k))];
    const f = k - Math.floor(k);
    return { a: lo.a + (hi.a - lo.a) * f, b: lo.b + (hi.b - lo.b) * f };
  };
  const ring = (k: number) => {
    const t = k / rings;
    const { a, b } = k === 0 ? { a: 1, b: 1 } : shape(t);
    return Array.from({ length: around }, (_, i) => {
      const angle = (i / around) * 2 * Math.PI;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      return [
        shell.center[0] + (shell.length / 2) * a * Math.sign(c) * Math.abs(c) ** power,
        shell.center[1] + (shell.width / 2) * b * Math.sign(s) * Math.abs(s) ** power,
        level + shell.ground + shell.height * t,
      ] as [number, number, number];
    });
  };
  const ringsOf = Array.from({ length: rings + 1 }, (_, k) => ring(k));
  const position: number[] = [];
  const index: number[] = [];
  for (const r of ringsOf) for (const p of r) position.push(...p);
  for (let k = 0; k < rings; k++) {
    for (let i = 0; i < around; i++) {
      const [a, b, c, d] = [k * around + i, k * around + ((i + 1) % around), (k + 1) * around + i, (k + 1) * around + ((i + 1) % around)];
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  group.add(
    new THREE.Mesh(
      geometry,
      lights.material({ color: '#c9d8ee', emissive: '#37445a', transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }),
    ),
  );
  // Seams of the membrane: every other ring and a meridian every 30°, so the shape reads in 3D.
  const seams: number[] = [];
  for (let k = 2; k <= rings; k += 2) {
    for (let i = 0; i < around; i++) seams.push(...ringsOf[k][i], ...ringsOf[k][(i + 1) % around]);
  }
  for (let i = 0; i < around; i += 6) {
    for (let k = 0; k < rings; k++) seams.push(...ringsOf[k][i], ...ringsOf[k + 1][i]);
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(seams, 3));
  group.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#cddcf2', transparent: true, opacity: 0.7 })));
  const label = labelSprite(`${shell.name} ${Math.round(shell.length)} × ${Math.round(shell.width)} м · h ${Math.round(shell.height)} м`);
  label.position.set(shell.center[0], shell.center[1] - shell.width / 2 - 2, level + shell.ground + 1.5);
  group.add(label);
  return group;
}

/**
 * Straight walls on four sides: panels between posts, a top rail, a band of windows and, if the
 * court is covered, a lid. Each face keeps its own materials so that the one between the camera and
 * the pitch can be faded — otherwise the walls would hide the very thing they enclose.
 */
interface WallFace {
  /** Outward normal, so that we know whether the camera stands outside this wall (or above the lid). */
  out: THREE.Vector3;
  at: THREE.Vector3;
  materials: THREE.Material[];
  near: boolean;
}

function walls(shell: Shell, level: number, faces: WallFace[], lights: LightSet): THREE.Group {
  const group = new THREE.Group();
  const [cx, cy] = shell.center;
  const base = level + shell.ground;
  const top = base + shell.height;
  const [a, b] = [shell.length / 2, shell.width / 2];
  // Profiled sheeting or a fence panel: grey-blue, a little self-lit so it never goes black.
  // Under floodlight the inside of a wall is warm and fairly bright; the self-light keeps it
  // from going black where the lamps do not reach.
  const shade = () => lights.material({ color: '#95908a', emissive: '#2a2119', side: THREE.DoubleSide });
  const trim = () => lights.material({ color: '#5f5a52', emissive: '#171310', side: THREE.DoubleSide });
  const glass = () => lights.material({ color: '#b7d0ea', emissive: '#2b3a4e', transparent: true, opacity: 0.55, side: THREE.DoubleSide });

  /** One wall: panels, posts, rails and the window band, all sharing its own materials. */
  const face = (out: THREE.Vector3, at: THREE.Vector3, along: THREE.Vector2, half: number) => {
    const panel = shade();
    const post = trim();
    const window = glass();
    const group_ = new THREE.Group();
    const angle = Math.atan2(along.y, along.x);
    const place = (mesh: THREE.Mesh, u: number, z: number) => {
      mesh.position.set(at.x + along.x * u, at.y + along.y * u, z);
      mesh.rotation.z = angle;
      group_.add(mesh);
    };
    // The panel itself, with a window band cut into it.
    const glass_ = Math.min(0.85, Math.max(0, shell.glazing ?? 0));
    const bandH = shell.height * glass_;
    const sill = base + Math.max(0.4, (shell.height - bandH) / 2);
    if (bandH > 0.2) {
      const lower = sill - base;
      const upper = shell.height - bandH - lower;
      if (lower > 0.05) place(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.06, lower), panel), 0, base + lower / 2);
      if (upper > 0.05) place(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.06, upper), panel), 0, top - upper / 2);
      place(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.04, bandH), window), 0, sill + bandH / 2);
    } else {
      place(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.06, shell.height), panel), 0, base + shell.height / 2);
    }
    // Posts every ~2.5 m and the rails top and bottom: the wall reads as a built thing.
    const posts = Math.max(2, Math.round((half * 2) / 2.5));
    for (let k = 0; k <= posts; k++) {
      place(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, shell.height), post), -half + (k * half * 2) / posts, base + shell.height / 2);
    }
    place(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.14, 0.1), post), 0, top - 0.05);
    place(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.14, 0.1), post), 0, base + 0.05);
    group.add(group_);
    faces.push({ out, at, materials: [panel, post, window], near: false });
  };

  face(new THREE.Vector3(0, -1, 0), new THREE.Vector3(cx, cy - b, base + shell.height / 2), new THREE.Vector2(1, 0), a);
  face(new THREE.Vector3(0, 1, 0), new THREE.Vector3(cx, cy + b, base + shell.height / 2), new THREE.Vector2(1, 0), a);
  face(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(cx - a, cy, base + shell.height / 2), new THREE.Vector2(0, 1), b);
  face(new THREE.Vector3(1, 0, 0), new THREE.Vector3(cx + a, cy, base + shell.height / 2), new THREE.Vector2(0, 1), b);

  if (shell.roof && shell.roof !== 'open') {
    // The lid goes see-through as soon as the camera looks down from above it.
    const material = shade();
    const lid = new THREE.Mesh(new THREE.BoxGeometry(shell.length, shell.width, 0.1), material);
    lid.position.set(cx, cy, top + 0.05);
    group.add(lid);
    faces.push({ out: new THREE.Vector3(0, 0, 1), at: new THREE.Vector3(cx, cy, top + 0.05), materials: [material], near: false });
  }
  const label = labelSprite(`${shell.name} h ${Math.round(shell.height)} м${shell.glazing ? ` · окна ${Math.round(shell.glazing * 100)} %` : ''}`);
  label.position.set(cx, cy - b - 2, base + 1.5);
  group.add(label);
  return group;
}

/** A stand-in person, 1.75 m tall, feet at the origin, facing +X. */
function personFigure(lights: LightSet): THREE.Group {
  const group = new THREE.Group();
  const vest = lights.material({ color: '#f5b13d', emissive: '#5a3c06' });
  const shirt = lights.material({ color: '#66748a', emissive: '#1a2230' });
  const trousers = lights.material({ color: '#2a3242', emissive: '#111722' });
  const skin = lights.material({ color: '#e2b58d', emissive: '#5c3a20' });
  const boot = lights.material({ color: '#16191f', emissive: '#070a0f' });
  const part = (sx: number, sy: number, sz: number, x: number, y: number, z: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  // Legs and arms hang from the hip and the shoulder, so they can swing while walking.
  const legs: THREE.Group[] = [];
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0, side * 0.1, 0.86);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.82), trousers);
    thigh.position.set(0, 0, -0.41);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.09), boot);
    shoe.position.set(0.05, 0, -0.815);
    leg.add(thigh, shoe);
    group.add(leg);
    legs.push(leg);
    const arm = new THREE.Group();
    arm.position.set(0, side * 0.235, 1.36);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.56), shirt);
    sleeve.position.set(0, 0, -0.28);
    arm.add(sleeve);
    group.add(arm);
    arms.push(arm);
  }
  group.userData.limbs = { legL: legs[0], legR: legs[1], armL: arms[0], armR: arms[1] };
  // Hi-vis vest over the shirt, with a reflective band.
  part(0.22, 0.34, 0.58, 0, 0, 1.18, vest);
  part(0.24, 0.36, 0.05, 0, 0, 1.2, lights.material({ color: '#e8eef7', emissive: '#2b323c' }));
  // Head, and a cap with a peak, so the figure reads as a person from behind.
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), skin);
  head.position.set(0, 0, 1.61);
  group.add(head);
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.112, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    lights.material({ color: '#1f2733', emissive: '#0b0f15' }),
  );
  cap.position.set(0, 0, 1.63);
  group.add(cap);
  part(0.1, 0.17, 0.015, 0.09, 0, 1.625, lights.material({ color: '#1b222c', emissive: '#090c11' }));
  group.add(footDisc());
  return group;
}

/** A soft disc under the feet so the person does not float in the dark. */
function footDisc(): THREE.Mesh {
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.26 }));
  disc.position.set(0, 0, 0.01);
  return disc;
}

/** The imported drawing as thin lines just above the ground. */
function drawingLines(lines: number[], level: number): THREE.LineSegments {
  const points: number[] = [];
  for (let k = 0; k < lines.length; k += 4) points.push(lines[k], lines[k + 1], level + 0.08, lines[k + 2], lines[k + 3], level + 0.08);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#aac0ee', transparent: true, opacity: 0.45 }));
}

/** Whether a mast on the near side stands right between the stand preset and the pitch. */
export function standIsBlocked(project: Project): boolean {
  const field = Stadium.field(project);
  if (!field) return false;
  const long = field.width >= field.height;
  const ax = long ? field.ax : field.ay;
  const ay = long ? field.ay : field.ax;
  const length = Math.max(field.width, field.height);
  return mastsOf(project).some((m) => {
    const dx = m.x - field.center[0];
    const dy = m.y - field.center[1];
    return dx * ay[0] + dy * ay[1] < 0 && Math.abs(dx * ax[0] + dy * ax[1]) < 0.2 * length;
  });
}

export interface Shot {
  preset: CameraPreset;
  width: number;
  height: number;
  labels: boolean;
}

/** Still pictures of the stadium at night, as JPEG data URLs, for the report. */
export function renderStills(project: Project, shots: Shot[]): string[] {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const stadium = new Stadium();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
  camera.up.set(0, 0, 1);
  const target = new THREE.Vector3();
  const out = shots.map(({ preset, width, height, labels }) => {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    stadium.update(project, { mode: 'photo', scaleMax: 1, beams: preset !== 'top', aims: false, labels });
    stadium.frame(camera, target, preset, project, { labels, top: 0.07, bottom: 0.05 });
    stadium.follow(camera);
    stadium.glare(camera);
    renderer.render(stadium.scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', 0.92);
  });
  stadium.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
