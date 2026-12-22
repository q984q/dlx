import * as THREE from 'three';
import type { Rect } from '../core/project';
import { DEG } from '../core/vec';
import type { MapField } from '../plan/map-field';
import { bandColors } from '../plan/palette';
import { pitchMarks } from '../plan/pitch-marks';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Яркость газона — его цвет, умноженный на освещённость; дальше мягкое сжатие, как у камеры.
const FRAGMENT = /* glsl */ `
  uniform sampler2D albedo;
  uniform sampler2D lux;
  uniform float exposure;
  uniform float bands;
  uniform float falseColor;
  uniform float levels[16];
  uniform vec3 colors[17];
  varying vec2 vUv;
  void main() {
    vec3 surface = texture2D(albedo, vUv).rgb;
    float e = texture2D(lux, vUv).r;
    vec3 lit = 1.0 - exp(-surface * (e * exposure + 0.012));
    vec3 band = colors[0];
    for (int i = 0; i < 16; i++) if (float(i) < bands && e >= levels[i]) band = colors[i + 1];
    // Белую разметку от травы отличает синий канал.
    vec3 chart = mix(band, vec3(1.0), 0.85 * smoothstep(0.2, 0.7, surface.b));
    gl_FragColor = vec4(mix(lit, chart, falseColor), 1.0);
    #include <colorspace_fragment>
  }
`;

/** Газон с разметкой, на который наложена рассчитанная освещённость. */
export class Ground {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** Земля вокруг поля: уходит в темноту, чтобы газон не висел в пустоте. */
  private readonly apron: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private surfaceKey = '';
  private luxTexture: THREE.DataTexture | null = null;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        albedo: { value: null },
        lux: { value: null },
        exposure: { value: 0.01 },
        bands: { value: 0 },
        falseColor: { value: 0 },
        levels: { value: new Array<number>(16).fill(1e9) },
        colors: { value: Array.from({ length: 17 }, () => new THREE.Color()) },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.apron = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#0c141a' }));
    this.apron.rotation.x = -Math.PI / 2;
    this.apron.position.y = -0.05;
    this.group.add(this.apron, this.mesh);
  }

  update(ground: Rect, pitch: Rect, map: MapField, average: number, maintenance: number, falseColor: boolean): void {
    const u = this.mesh.material.uniforms;
    this.apron.scale.set(ground.l * 5, ground.w * 5, 1);
    this.apron.position.set(ground.cx, -0.05, -ground.cy);
    const key = JSON.stringify([ground, pitch]);
    if (key !== this.surfaceKey) {
      this.surfaceKey = key;
      this.mesh.geometry.dispose();
      this.mesh.geometry = new THREE.PlaneGeometry(ground.l, ground.w);
      this.mesh.position.set(ground.cx, 0, -ground.cy);
      (u.albedo!.value as THREE.Texture | null)?.dispose();
      u.albedo!.value = paintSurface(ground, pitch);
    }
    this.updateLux(map, maintenance);
    u.lux!.value = this.luxTexture;
    // Экспозиция подобрана по среднему уровню поля: и 80, и 2500 лк видно одинаково хорошо.
    u.exposure!.value = 4 / Math.max(average, 1);
    u.falseColor!.value = falseColor ? 1 : 0;
    const colors = bandColors(map.levels.length, 'night');
    u.bands!.value = Math.min(16, map.levels.length);
    const levels = u.levels!.value as number[];
    const target = u.colors!.value as THREE.Color[];
    colors.slice(0, 17).forEach((c, i) => target[i]!.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace));
    for (let i = 0; i < 16; i++) levels[i] = map.levels[i] ?? 1e9;
  }

  private updateLux(map: MapField, maintenance: number): void {
    const { nx, ny, values } = map;
    let t = this.luxTexture;
    if (!t || t.image.width !== nx || t.image.height !== ny) {
      t?.dispose();
      t = new THREE.DataTexture(new Uint16Array(nx * ny), nx, ny, THREE.RedFormat, THREE.HalfFloatType);
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      this.luxTexture = t;
    }
    const data = t.image.data as unknown as Uint16Array;
    for (let i = 0; i < values.length; i++) data[i] = THREE.DataUtils.toHalfFloat(Math.min(60000, Math.max(0, values[i]!) * maintenance));
    t.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.apron.geometry.dispose();
    this.apron.material.dispose();
    this.luxTexture?.dispose();
    (this.mesh.material.uniforms.albedo!.value as THREE.Texture | null)?.dispose();
  }
}

/** Газон с полосами стрижки и белой разметкой. */
function paintSurface(ground: Rect, pitch: Rect): THREE.CanvasTexture {
  const k = Math.min(16, 2048 / Math.max(ground.l, ground.w));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(ground.l * k);
  canvas.height = Math.round(ground.w * k);
  const ctx = canvas.getContext('2d')!;
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const width = along ? pitch.w : pitch.l;
  const marks = pitchMarks(length, width);
  const grass = (light: number) => `rgb(${Math.round(44 * light)} ${Math.round(92 * light)} ${Math.round(42 * light)})`;
  ctx.fillStyle = grass(0.72);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate((pitch.cx - ground.cx + ground.l / 2) * k, (ground.cy - pitch.cy + ground.w / 2) * k);
  if (!along) ctx.rotate(-Math.PI / 2);
  ctx.scale(k, k);
  const step = length / marks.stripes;
  for (let i = 0; i < marks.stripes; i++) {
    ctx.fillStyle = grass(i % 2 ? 1 : 0.86);
    ctx.fillRect(-length / 2 + i * step, -width / 2, step + 0.02, width);
  }
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = Math.max(0.14, 1.6 / k);
  ctx.beginPath();
  for (const line of marks.lines) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, -y) : ctx.moveTo(x, -y)));
  for (const a of marks.arcs) {
    ctx.moveTo(a.x + a.r * Math.cos(a.from * DEG), -(a.y + a.r * Math.sin(a.from * DEG)));
    ctx.arc(a.x, -a.y, a.r, -a.from * DEG, -a.to * DEG, true);
  }
  ctx.stroke();
  for (const [x, y] of marks.spots) {
    ctx.beginPath();
    ctx.arc(x, -y, 0.2, 0, 7);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  return texture;
}
