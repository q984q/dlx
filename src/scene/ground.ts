import * as THREE from 'three';
import type { Rect } from '../core/project';
import type { Underlay } from '../core/underlay';
import { DEG } from '../core/vec';
import type { MapField } from '../plan/map-field';
import { bandColors } from '../plan/palette';
import { pitchMarks } from '../plan/pitch-marks';
import { imageFor } from '../plan/underlay-image';
import { findSport } from '../core/sports';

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
  /** Вид объекта: от него зависит разметка на полу. */
  private sport = 'football';
  private luxTexture: THREE.DataTexture | null = null;
  /** Последние аргументы отрисовки: по ним поверхность перерисовывается, когда подложка догрузилась. */
  private last: { ground: Rect; pitch: Rect; underlay?: Underlay } | null = null;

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

  update(
    project: { ground: Rect; pitch: Rect; underlay?: Underlay },
    map: MapField,
    average: number,
    maintenance: number,
    falseColor: boolean,
    sport = 'football',
  ): void {
    this.sport = sport;
    const { ground, pitch } = project;
    const underlay = project.underlay;
    const u = this.mesh.material.uniforms;
    this.last = { ground, pitch, underlay };
    this.apron.scale.set(ground.l * 5, ground.w * 5, 1);
    this.apron.position.set(ground.cx, -0.05, -ground.cy);
    const shown = underlay?.visible ? underlay : undefined;
    const key = JSON.stringify([ground, pitch, sport, shown && underlayKey(shown)]);
    if (key !== this.surfaceKey) this.paintSurface(ground, pitch, sport, shown);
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

  /** Подложка догрузилась: перерисовать поверхность, не дожидаясь правки проекта. */
  refresh(): void {
    const last = this.last;
    if (!last) return;
    this.paintSurface(last.ground, last.pitch, this.sport, last.underlay?.visible ? last.underlay : undefined);
  }

  private paintSurface(ground: Rect, pitch: Rect, sport: string, underlay?: Underlay): void {
    const u = this.mesh.material.uniforms;
    this.surfaceKey = JSON.stringify([ground, pitch, sport, underlay && underlayKey(underlay)]);
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.PlaneGeometry(ground.l, ground.w);
    this.mesh.position.set(ground.cx, 0, -ground.cy);
    (u.albedo!.value as THREE.Texture | null)?.dispose();
    u.albedo!.value = paintSurface(ground, pitch, sport, underlay);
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

/** Отпечаток подложки для ключа: сам data URL в ключ не кладём, он весит сотни килобайт. */
function underlayKey(u: Underlay): string {
  return `${u.cx}|${u.cy}|${u.mPerPx}|${u.rotation}|${u.opacity}|${u.image.length}|${u.image.slice(24, 56)}`;
}

/** Газон с полосами стрижки и белой разметкой. */
function paintSurface(ground: Rect, pitch: Rect, sport = 'football', underlay?: Underlay): THREE.CanvasTexture {
  const place = findSport(sport).place;
  // Футзал играют в зале: пол зала, а не газон.
  const court = place === 'hall' || (sport !== 'football' && sport !== 'futsal');
  const k = Math.min(16, 2048 / Math.max(ground.l, ground.w));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(ground.l * k);
  canvas.height = Math.round(ground.w * k);
  const ctx = canvas.getContext('2d')!;
  const along = pitch.l >= pitch.w;
  const length = along ? pitch.l : pitch.w;
  const width = along ? pitch.w : pitch.l;
  const marks = pitchMarks(length, width, sport);
  // Газон — зелёный с полосами стрижки; пол в зале — тёплое дерево, на открытой площадке — тартан.
  const base = place === 'hall' ? [158, 116, 74] : [86, 104, 118];
  const grass = (light: number) =>
    court
      ? `rgb(${base.map((c) => Math.round(c * light)).join(' ')})`
      : `rgb(${Math.round(44 * light)} ${Math.round(92 * light)} ${Math.round(42 * light)})`;
  ctx.fillStyle = grass(0.72);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate((pitch.cx - ground.cx + ground.l / 2) * k, (ground.cy - pitch.cy + ground.w / 2) * k);
  if (!along) ctx.rotate(-Math.PI / 2);
  ctx.scale(k, k);
  const step = marks.stripes > 0 ? length / marks.stripes : length;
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
  // Штриховые линии: 9 м в гандболе и полукруг штрафной в баскетболе.
  ctx.beginPath();
  for (const line of marks.dashed) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, -y) : ctx.moveTo(x, -y)));
  ctx.setLineDash([0.35, 0.3]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (marks.net) {
    const half = marks.net.length / 2;
    ctx.beginPath();
    ctx.moveTo(0, -half);
    ctx.lineTo(0, half);
    ctx.lineWidth = Math.max(0.14, 4 / k);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.14, 1.6 / k);
  }
  for (const hoop of marks.hoops ?? []) {
    ctx.beginPath();
    ctx.moveTo(hoop.board, -hoop.boardWidth / 2);
    ctx.lineTo(hoop.board, hoop.boardWidth / 2);
    ctx.lineWidth = Math.max(0.14, 4 / k);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.14, 1.6 / k);
    ctx.beginPath();
    ctx.arc(hoop.x, 0, 0.225, 0, 7);
    ctx.stroke();
  }
  for (const [x, y] of marks.spots) {
    ctx.beginPath();
    ctx.arc(x, -y, 0.2, 0, 7);
    ctx.fill();
  }

  // Подложка ложится поверх газона умножением, уже после разметки: белая бумага чертежа
  // не видна, а его линии темнеют — и на траве, и на поле.
  const image = underlay ? imageFor(underlay.image) : null;
  if (underlay && image) {
    const a = (underlay.rotation * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const s = underlay.mPerPx;
    const W = underlay.width;
    const H = underlay.height;
    const A = k * s * cos;
    const B = -k * s * sin;
    const C = k * s * sin;
    const D = -k * s * cos;
    const E = k * (underlay.cx - ground.cx + ground.l / 2) + A * (-W / 2) + C * (-H / 2);
    const F = k * (ground.cy - underlay.cy + ground.w / 2) + B * (-W / 2) + D * (-H / 2);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, underlay.opacity));
    ctx.globalCompositeOperation = 'multiply';
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(A, B, C, D, E, F);
    ctx.drawImage(image, 0, 0, W, H);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  return texture;
}
