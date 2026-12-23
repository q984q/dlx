/**
 * The light in the 3D picture is the light of the project, not of a lamp of the viewer's choosing.
 *
 * Every lit surface — the pitch, the stands, the masts, the walls, the roof, the person on the
 * grass — takes its brightness from the same floodlights the numbers are made of: the photometric
 * table of the luminaire's type, its aiming axis, the distance and the cosine of the angle of
 * incidence, and the shadow of the grandstands and the buildings. That makes a low mast leave a
 * dark band where it really leaves one, the top of a stand lighter than its foot, and the far
 * corner dimmer than the middle.
 *
 * The photometry travels to the GPU as one small table resampled to C every 10° and gamma every 5°:
 * a few kilobytes instead of a megabyte of a full IES file. The lamps travel as uniform arrays
 * capped at MAX_LIGHTS — a project with more luminaires falls back to the calculated map, which
 * stays exact (`LightSet.truncated` says when). `illuminanceAt` is the same arithmetic in
 * TypeScript, so a test can compare it with `calc/illuminance` on the same project.
 */
import * as THREE from 'three';
import { intensity } from '../calc/illuminance';
import { standRect, standTop } from '../calc/occlusion';
import type { Building, Project, Vec3 } from '../model';
import { pitchFrame } from '../project/frame';

/** Lamps the shaders sum up; beyond this the calculated map is used. */
export const MAX_LIGHTS = 96;
/** Solids that cast a shadow in the picture: stands and buildings. */
export const MAX_BOXES = 6;
/** C planes of the photometry table, 10° apart. */
export const ATLAS_C = 36;
/** Gamma angles of the photometry table, 5° apart. */
export const ATLAS_G = 19;

/** An axis-aligned solid that blocks the light: a stand or a building. */
export interface Occluder {
  min: Vec3;
  max: Vec3;
}

export interface LightData {
  count: number;
  /** Lamps left out because the project has more than MAX_LIGHTS of them. */
  dropped: number;
  pos: Float32Array;
  aim: Float32Array;
  /** Local X of the luminaire (the C0 plane) in world axes. */
  ax: Float32Array;
  /** Local Y of the luminaire (the C90 plane) in world axes. */
  ay: Float32Array;
  /** Kilolumens including the luminaire factor and the maintenance factor. */
  klm: Float32Array;
  /** First row of the type's block in the photometry table. */
  row: Float32Array;
  /** cos of the highest gamma the type still sends light to, negated: the cheap cone test. */
  cosCut: Float32Array;
  /** C planes fastest (ATLAS_G values a row), one block of ATLAS_C rows per type. */
  atlas: Float32Array;
  types: number;
}

export interface LightOptions {
  /** Maintenance factor of the project, as in the numbers. */
  maintenance?: number;
}

/** The photometry of every type, resampled to the gamma and C steps of the atlas. */
function atlasOf(project: Project): { values: Float32Array; types: number } {
  const types = project.types.length;
  const values = new Float32Array(types * ATLAS_C * ATLAS_G);
  project.types.forEach((type, k) => {
    for (let c = 0; c < ATLAS_C; c++) {
      for (let g = 0; g < ATLAS_G; g++) {
        values[(k * ATLAS_C + c) * ATLAS_G + g] = intensity(type.photometry, c * 10, (g * 90) / (ATLAS_G - 1));
      }
    }
  });
  return { values, types };
}

const DEG = Math.PI / 180;

/** Packs the project's luminaires into the arrays the shaders read. */
export function buildLightData(project: Project, options: LightOptions = {}): LightData {
  const maintenance = options.maintenance ?? project.maintenance ?? 1;
  const byId = new Map(project.types.map((t, k) => [t.id, k]));
  const rows = new Map(project.types.map((t, k) => [t.id, (k * ATLAS_C)]));
  const cut = new Map(project.types.map((t) => [t.id, -Math.cos((t.photometry.g[t.photometry.g.length - 1] ?? 90) * DEG)]));
  const atlas = atlasOf(project);
  const usable = project.lums
    .filter((lum) => byId.has(lum.typeId))
    .map((lum) => ({ lum, klm: (lum.flux * lum.factor) / 1000 }))
    .sort((a, b) => b.klm - a.klm || a.lum.id - b.lum.id);
  const picked = usable.slice(0, MAX_LIGHTS);
  const count = picked.length;
  const data: LightData = {
    count,
    dropped: usable.length - count,
    pos: new Float32Array(MAX_LIGHTS * 3),
    aim: new Float32Array(MAX_LIGHTS * 3),
    ax: new Float32Array(MAX_LIGHTS * 3),
    ay: new Float32Array(MAX_LIGHTS * 3),
    klm: new Float32Array(MAX_LIGHTS),
    row: new Float32Array(MAX_LIGHTS),
    cosCut: new Float32Array(MAX_LIGHTS),
    atlas: atlas.values,
    types: atlas.types,
  };
  picked.forEach(({ lum, klm }, i) => {
    const [x0, x1, x2] = lum.rot;
    // The photometric centre sits `offset` metres behind the mounting point along the aiming axis.
    const type = project.types[byId.get(lum.typeId)!];
    const off = type.offset;
    data.pos.set([lum.pos[0] - x2[0] * off, lum.pos[1] - x2[1] * off, lum.pos[2] - x2[2] * off], i * 3);
    data.aim.set([-x2[0], -x2[1], -x2[2]], i * 3);
    data.ax.set(x0, i * 3);
    data.ay.set(x1, i * 3);
    data.klm[i] = klm * maintenance;
    data.row[i] = rows.get(lum.typeId)!;
    data.cosCut[i] = cut.get(lum.typeId)!;
  });
  return data;
}

/** Grandstands and buildings as boxes: the only solids the model lets cast a shadow. */
export function occludersOf(project: Project, level: number): Occluder[] {
  const boxes: Occluder[] = [];
  const field = project.field ?? project.grids[0];
  if (field) {
    const frame = pitchFrame(field);
    for (const s of project.stands ?? []) {
      const [u0, v0, u1, v1] = standRect(frame, s);
      const [x0, y0] = frame.world(u0, v0);
      const [x1, y1] = frame.world(u1, v1);
      const top = Math.max(standTop(s), s.roof ?? 0);
      if (top <= 0.05) continue;
      boxes.push({
        min: [Math.min(x0, x1), Math.min(y0, y1), level],
        max: [Math.max(x0, x1), Math.max(y0, y1), level + top],
      });
    }
  }
  for (const b of project.buildings ?? []) {
    if (b.h <= 0.01) continue;
    const box = buildingBox(b, level);
    if (box) boxes.push(box);
  }
  const volume = (b: Occluder) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
  return boxes.sort((a, b) => volume(b) - volume(a)).slice(0, MAX_BOXES);
}

function buildingBox(b: Building, level: number): Occluder | undefined {
  const cos = Math.cos(b.angle);
  const sin = Math.sin(b.angle);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [u, v] of [
    [-b.w / 2, -b.d / 2],
    [b.w / 2, -b.d / 2],
    [b.w / 2, b.d / 2],
    [-b.w / 2, b.d / 2],
  ]) {
    xs.push(b.x + u * cos - v * sin);
    ys.push(b.y + u * sin + v * cos);
  }
  return {
    min: [Math.min(...xs), Math.min(...ys), level],
    max: [Math.max(...xs), Math.max(...ys), level + b.h],
  };
}

/**
 * The same sum the shaders do, in TypeScript: illuminance at a point with a normal, in lux.
 * Slow on purpose — it is the reference the GPU path is checked against.
 */
export function illuminanceAt(data: LightData, occluders: Occluder[], p: Vec3, n: Vec3): number {
  let sum = 0;
  for (let i = 0; i < data.count; i++) {
    const dx = data.pos[3 * i] - p[0];
    const dy = data.pos[3 * i + 1] - p[1];
    const dz = data.pos[3 * i + 2] - p[2];
    const r2 = dx * dx + dy * dy + dz * dz;
    if (r2 < 1e-4) continue;
    const r = Math.sqrt(r2);
    const ux = dx / r;
    const uy = dy / r;
    const uz = dz / r;
    const cosG = ux * data.aim[3 * i] + uy * data.aim[3 * i + 1] + uz * data.aim[3 * i + 2];
    if (cosG > data.cosCut[i]) continue;
    const inc = ux * n[0] + uy * n[1] + uz * n[2];
    if (inc <= 0) continue;
    if (blocked(occluders, p, [ux, uy, uz], r)) continue;
    const gamma = Math.acos(Math.max(-1, Math.min(1, -cosG))) / DEG;
    const cx = -(ux * data.ax[3 * i] + uy * data.ax[3 * i + 1] + uz * data.ax[3 * i + 2]);
    const cy = -(ux * data.ay[3 * i] + uy * data.ay[3 * i + 1] + uz * data.ay[3 * i + 2]);
    const c = Math.atan2(cy, cx) / DEG;
    sum += atlasSample(data, data.row[i], gamma, c) * data.klm[i] * inc / r2;
  }
  return sum;
}

/** Bilinear in gamma, nearest in C: the table is 5° and 10° apart. */
function atlasSample(data: LightData, row: number, gamma: number, c: number): number {
  const gy = (Math.max(0, Math.min(90, gamma)) / 90) * (ATLAS_G - 1);
  const g0 = Math.floor(gy);
  const g1 = Math.min(g0 + 1, ATLAS_G - 1);
  const ci = ((Math.round(c / 10) % ATLAS_C) + ATLAS_C) % ATLAS_C;
  const base = (row + ci) * ATLAS_G;
  return data.atlas[base + g0] + (data.atlas[base + g1] - data.atlas[base + g0]) * (gy - g0);
}

function blocked(occluders: Occluder[], p: Vec3, u: Vec3, reach: number): boolean {
  for (const box of occluders) {
    let enter = -Infinity;
    let exit = Infinity;
    for (let k = 0; k < 3; k++) {
      const inv = 1 / u[k];
      const a = (box.min[k] - p[k]) * inv;
      const b = (box.max[k] - p[k]) * inv;
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    if (exit > Math.max(enter, 0.05) && enter < reach - 0.05) return true;
  }
  return false;
}

/** The uniforms the shaders read; every material of the scene shares these objects. */
export interface LightUniforms {
  uLightCount: { value: number };
  uLightPos: { value: Float32Array };
  uLightAim: { value: Float32Array };
  uLightX: { value: Float32Array };
  uLightY: { value: Float32Array };
  uLightKlm: { value: Float32Array };
  uLightRow: { value: Float32Array };
  uLightCosCut: { value: Float32Array };
  uPhoto: { value: THREE.Texture | null };
  uPhotoSize: { value: THREE.Vector2 };
  uBoxCount: { value: number };
  uBoxMin: { value: Float32Array };
  uBoxMax: { value: Float32Array };
  /** 1 / lux of a well-exposed surface, shared with the ground. */
  uExposure: { value: number };
}

export const LIGHT_UNIFORMS = /* glsl */ `
  uniform int uLightCount;
  uniform vec3 uLightPos[${MAX_LIGHTS}];
  uniform vec3 uLightAim[${MAX_LIGHTS}];
  uniform vec3 uLightX[${MAX_LIGHTS}];
  uniform vec3 uLightY[${MAX_LIGHTS}];
  uniform float uLightKlm[${MAX_LIGHTS}];
  uniform float uLightRow[${MAX_LIGHTS}];
  uniform float uLightCosCut[${MAX_LIGHTS}];
  uniform sampler2D uPhoto;
  uniform vec2 uPhotoSize;
  uniform int uBoxCount;
  uniform vec3 uBoxMin[${MAX_BOXES}];
  uniform vec3 uBoxMax[${MAX_BOXES}];
`;

export const LIGHT_FUNCTIONS = /* glsl */ `
  const float LIGHT_DEG = 57.29577951308232;
  // Intensity of a type at a gamma and a C angle, cd/klm, read from the table on the GPU.
  float atlasIntensity(float row, float gamma, float c) {
    float gy = clamp(gamma, 0.0, 90.0) / 90.0 * (uPhotoSize.x - 1.0);
    float g0 = floor(gy);
    float g1 = min(g0 + 1.0, uPhotoSize.x - 1.0);
    float ci = mod(floor(c / 10.0 + 0.5), ${ATLAS_C}.0);
    float v = (row * ${ATLAS_C}.0 + ci + 0.5) / uPhotoSize.y;
    float a = texture2D(uPhoto, vec2((g0 + 0.5) / uPhotoSize.x, v)).r;
    float b = texture2D(uPhoto, vec2((g1 + 0.5) / uPhotoSize.x, v)).r;
    return mix(a, b, gy - g0);
  }

  // True when the ray from p towards the light passes through a stand or a building.
  bool blockedByBox(vec3 p, vec3 u, float reach) {
    for (int k = 0; k < ${MAX_BOXES}; k++) {
      if (k >= uBoxCount) break;
      vec3 inv = 1.0 / u;
      vec3 t0 = (uBoxMin[k] - p) * inv;
      vec3 t1 = (uBoxMax[k] - p) * inv;
      vec3 near = min(t0, t1);
      vec3 far = max(t0, t1);
      float enter = max(max(near.x, near.y), near.z);
      float leave = min(min(far.x, far.y), far.z);
      if (leave > max(enter, 0.05) && enter < reach - 0.05) return true;
    }
    return false;
  }

  // Illuminance in lux at a point with a normal, from every lamp of the project.
  float lightAt(vec3 p, vec3 n) {
    float sum = 0.0;
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
      if (i >= uLightCount) break;
      vec3 d = uLightPos[i] - p;
      float r2 = dot(d, d);
      if (r2 < 0.0001) continue;
      float r = sqrt(r2);
      vec3 u = d / r;
      float cosG = dot(u, uLightAim[i]);
      if (cosG > uLightCosCut[i]) continue;
      float inc = dot(n, u);
      if (inc <= 0.0) continue;
      if (blockedByBox(p, u, r)) continue;
      float gamma = acos(clamp(-cosG, -1.0, 1.0)) * LIGHT_DEG;
      float c = atan(-dot(u, uLightY[i]), -dot(u, uLightX[i])) * LIGHT_DEG;
      sum += atlasIntensity(uLightRow[i], gamma, c) * uLightKlm[i] * inc / r2;
    }
    return sum;
  }
`;

/** Vertex shader of a lit solid: the light is summed per vertex, which is enough for boxes. */
export const LIT_VERTEX = /* glsl */ `
  varying vec3 vWorldLit;
  varying float vLight;
  #include <fog_pars_vertex>
  ${LIGHT_UNIFORMS}
  ${LIGHT_FUNCTIONS}
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldLit = world.xyz;
    vec3 n = normalize(mat3(modelMatrix) * normal);
    vLight = lightAt(world.xyz, n);
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

/**
 * The same light for a skinned mesh: a character has to follow its bones, so the vertex is put
 * through the skeleton before it is lit. The renderer supplies the bone texture and the bind
 * matrices for any skinned mesh, and the shader chunks do the rest.
 */
export const LIT_SKIN_VERTEX = /* glsl */ `
  varying vec3 vWorldLit;
  varying float vLight;
  #include <common>
  #include <skinning_pars_vertex>
  #include <fog_pars_vertex>
  ${LIGHT_UNIFORMS}
  ${LIGHT_FUNCTIONS}
  void main() {
    vec3 transformed = position;
    vec3 objectNormal = normal;
    #include <skinbase_vertex>
    #include <skinning_vertex>
    #include <skinnormal_vertex>
    vec4 world = modelMatrix * vec4(transformed, 1.0);
    vWorldLit = world.xyz;
    vec3 n = normalize(mat3(modelMatrix) * objectNormal);
    vLight = lightAt(world.xyz, n);
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

export const LIT_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform vec3 uEmissive;
  uniform float uOpacity;
  uniform float uExposure;
  varying vec3 vWorldLit;
  varying float vLight;
  #include <fog_pars_fragment>
  void main() {
    // The same metring as the ground: the light stays proportional, bright faces burn out, the
    // shaded part of a stand stays dark.
    float e = clamp(vLight * uExposure, 0.0, 16.0);
    vec3 lit = uColour * (uEmissive + vec3(1.0, 0.965, 0.91) * e * 1.35);
    vec3 colour = lit / (1.0 + lit * 0.35);
    gl_FragColor = vec4(colour, uOpacity);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export interface LitParams {
  color: THREE.ColorRepresentation;
  /** Night-sky fill of the surface, the colour it keeps where no lamp reaches it. */
  emissive?: THREE.ColorRepresentation;
  opacity?: number;
  transparent?: boolean;
  side?: THREE.Side;
  depthWrite?: boolean;
  /** A skinned mesh of a character: its vertices are moved by the bones before they are lit. */
  skinned?: boolean;
}

/**
 * The lights of one project, ready for the shaders, plus the materials lit by them. The uniform
 * objects are shared by every material, so a change of the scheme reaches the whole scene at once.
 */
export class LightSet {
  readonly uniforms: LightUniforms = {
    uLightCount: { value: 0 },
    uLightPos: { value: new Float32Array(MAX_LIGHTS * 3) },
    uLightAim: { value: new Float32Array(MAX_LIGHTS * 3) },
    uLightX: { value: new Float32Array(MAX_LIGHTS * 3) },
    uLightY: { value: new Float32Array(MAX_LIGHTS * 3) },
    uLightKlm: { value: new Float32Array(MAX_LIGHTS) },
    uLightRow: { value: new Float32Array(MAX_LIGHTS) },
    uLightCosCut: { value: new Float32Array(MAX_LIGHTS) },
    uPhoto: { value: null },
    uPhotoSize: { value: new THREE.Vector2(ATLAS_G, 1) },
    uBoxCount: { value: 0 },
    uBoxMin: { value: new Float32Array(MAX_BOXES * 3) },
    uBoxMax: { value: new Float32Array(MAX_BOXES * 3) },
    uExposure: { value: 0.002 },
  };

  /** Lamps the project has but the shaders do not sum; the ground then keeps the calculated map. */
  truncated = false;
  /** Data of the last `update`, so callers can check it and tests can read it. */
  data?: LightData;
  private atlas?: THREE.DataTexture;
  private atlasKey = '';

  update(project: Project, level: number) {
    const data = buildLightData(project);
    this.data = data;
    this.truncated = data.dropped > 0;
    const u = this.uniforms;
    u.uLightCount.value = data.count;
    u.uLightPos.value.set(data.pos);
    u.uLightAim.value.set(data.aim);
    u.uLightX.value.set(data.ax);
    u.uLightY.value.set(data.ay);
    u.uLightKlm.value.set(data.klm);
    u.uLightRow.value.set(data.row);
    u.uLightCosCut.value.set(data.cosCut);
    const boxes = occludersOf(project, level);
    u.uBoxCount.value = boxes.length;
    boxes.forEach((box, k) => {
      u.uBoxMin.value.set(box.min, k * 3);
      u.uBoxMax.value.set(box.max, k * 3);
    });
    this.updateAtlas(project, data);
  }

  private updateAtlas(project: Project, data: LightData) {
    const key = project.types.map((t) => `${t.id}:${t.photometry.i.length}x${t.photometry.g.length}`).join('|');
    if (key === this.atlasKey) return;
    this.atlasKey = key;
    const rows = data.types * ATLAS_C;
    const half = new Uint16Array(ATLAS_G * rows);
    for (let k = 0; k < half.length; k++) half[k] = THREE.DataUtils.toHalfFloat(data.atlas[k]);
    const texture = new THREE.DataTexture(half, ATLAS_G, Math.max(1, rows), THREE.RedFormat, THREE.HalfFloatType);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    this.atlas?.dispose();
    this.atlas = texture;
    this.uniforms.uPhoto.value = texture;
    this.uniforms.uPhotoSize.value.set(ATLAS_G, Math.max(1, rows));
  }

  /**
   * A material for a solid in the scene: its colour, lit by the project's own lamps. The uniforms
   * are shared, not cloned, so the whole scene follows one scheme; the material itself is disposed
   * with the mesh that wears it.
   */
  material(params: LitParams): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      vertexShader: params.skinned ? LIT_SKIN_VERTEX : LIT_VERTEX,
      fragmentShader: LIT_FRAGMENT,
      fog: true,
      side: params.side ?? THREE.FrontSide,
      transparent: params.transparent ?? false,
      depthWrite: params.depthWrite ?? true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        ...this.uniforms,
        uColour: { value: new THREE.Color(params.color) },
        uEmissive: { value: new THREE.Color(params.emissive ?? '#0b111d') },
        uOpacity: { value: params.opacity ?? 1 },
      },
    });
    return material;
  }

  dispose() {
    this.atlas?.dispose();
    this.atlas = undefined;
    this.uniforms.uPhoto.value = null;
    this.atlasKey = '';
  }
}
