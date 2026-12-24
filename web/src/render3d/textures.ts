/** Procedurally painted textures for the 3D stadium (no image files). */
import * as THREE from 'three';
import type { Area } from '../model';
import { colorRGB } from '../render/colormap';
import { paintSurfaceLines, type SurfaceKind, surfaceOf, surfacePattern } from './surfaces';

/** The stretch of ground that gets a light map, as a world-axis rectangle. */
export interface Land {
  x0: number;
  y0: number;
  width: number;
  height: number;
}

/** Deterministic noise, so the grass does not shimmer when the scene is rebuilt. */
export function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Tiling grain that keeps the grass from looking flat up close. */
export function grainTexture(): THREE.DataTexture {
  const next = random(7);
  const data = new Uint8Array(256 * 256 * 4);
  for (let k = 0; k < 256 * 256; k++) data.set([next() * 255, next() * 255, next() * 255, 255], 4 * k);
  const texture = new THREE.DataTexture(data, 256, 256);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Grass beyond the lines, metres. */
export const runOff = (length: number) => (length >= 60 ? 5 : 2);

/**
 * The ground seen from above: the surface of this object (grass, tartan, ice, parquet, asphalt) with
 * its own lines, and — for grass — mowing stripes aimed along the pitch, which a tiled image cannot do.
 */
export function paintGround(field: Area, land: Land, surface: SurfaceKind = 'grass', marking?: string): THREE.CanvasTexture {
  const scale = 2048 / Math.max(land.width, land.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(land.width * scale);
  canvas.height = Math.round(land.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#272b31';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // From here on draw in pitch metres, x along the longer side.
  const long = field.width >= field.height;
  const [ax, ay] = long ? [field.ax, field.ay] : [field.ay, field.ax];
  const length = Math.max(field.width, field.height);
  const width = Math.min(field.width, field.height);
  ctx.setTransform(
    ax[0] * scale,
    -ax[1] * scale,
    ay[0] * scale,
    -ay[1] * scale,
    (field.center[0] - land.x0) * scale,
    (land.y0 + land.height - field.center[1]) * scale,
  );
  const def = surfaceOf(surface);
  const margin = runOff(length) + (surface === 'tartan' ? 2 : 0);
  ctx.fillStyle = def.base;
  ctx.fillRect(-length / 2 - margin, -width / 2 - margin, length + 2 * margin, width + 2 * margin);
  if (surface === 'grass') {
    const stripes = Math.max(8, Math.round(length / 5.25));
    for (let k = 0; k < stripes; k++) {
      ctx.fillStyle = k % 2 ? '#418f37' : '#377d30';
      ctx.fillRect(-length / 2 + (k * length) / stripes, -width / 2, length / stripes + 0.05, width);
    }
  }
  // The texture tile on top: grain for grass, the whole look for ice, tartan, parquet and asphalt.
  const pattern = surfacePattern(ctx, surface, def.metres);
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = surface === 'grass' ? 0.45 : 1;
    ctx.fillStyle = pattern;
    ctx.fillRect(-length / 2 - margin, -width / 2 - margin, length + 2 * margin, width + 2 * margin);
    ctx.restore();
  }
  paintSurfaceLines(ctx, surface, length, width, marking, pattern);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * The floor of a room. Without a surface it is a neutral floor with a metre grid; with one (a hall,
 * a rink) it is the real thing: parquet or ice, with the lines of the game.
 */
export function paintRoom(field: Area, land: Land, surface?: SurfaceKind, marking?: string): THREE.CanvasTexture {
  const scale = Math.min(160, 2048 / Math.max(land.width, land.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(4, Math.round(land.width * scale));
  canvas.height = Math.max(4, Math.round(land.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#23272e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // From here on draw in room metres, axes of the field.
  ctx.setTransform(
    field.ax[0] * scale,
    -field.ax[1] * scale,
    field.ay[0] * scale,
    -field.ay[1] * scale,
    (field.center[0] - land.x0) * scale,
    (land.y0 + land.height - field.center[1]) * scale,
  );
  if (surface) {
    const def = surfaceOf(surface);
    ctx.fillStyle = def.base;
    ctx.fillRect(-field.width / 2, -field.height / 2, field.width, field.height);
    const pattern = surfacePattern(ctx, surface, def.metres);
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(-field.width / 2, -field.height / 2, field.width, field.height);
    }
    paintSurfaceLines(ctx, surface, field.width, field.height, marking);
    ctx.strokeStyle = 'rgba(226, 236, 252, 0.5)';
    ctx.lineWidth = 0.06;
    ctx.strokeRect(-field.width / 2, -field.height / 2, field.width, field.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }
  ctx.fillStyle = '#3b4149';
  ctx.fillRect(-field.width / 2, -field.height / 2, field.width, field.height);
  ctx.strokeStyle = 'rgba(206, 220, 240, 0.14)';
  ctx.lineWidth = 0.025;
  const step = Math.max(0.5, field.width > 20 ? 2 : 1);
  for (let x = -field.width / 2; x <= field.width / 2 + 1e-6; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, -field.height / 2);
    ctx.lineTo(x, field.height / 2);
    ctx.stroke();
  }
  for (let y = -field.height / 2; y <= field.height / 2 + 1e-6; y += step) {
    ctx.beginPath();
    ctx.moveTo(-field.width / 2, y);
    ctx.lineTo(field.width / 2, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(226, 236, 252, 0.5)';
  ctx.lineWidth = 0.06;
  ctx.strokeRect(-field.width / 2, -field.height / 2, field.width, field.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The false-colour ramp as a 1-D lookup texture. */
export function rampTexture(): THREE.DataTexture {
  const data = new Uint8Array(256 * 4);
  for (let k = 0; k < 256; k++) data.set([...colorRGB(k / 255), 255], 4 * k);
  const texture = new THREE.DataTexture(data, 256, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Soft round glow for lamps. */
export function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.12, 'rgba(255,250,232,0.75)');
  gradient.addColorStop(0.35, 'rgba(255,238,190,0.18)');
  gradient.addColorStop(1, 'rgba(255,230,170,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function skyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#02040b');
  gradient.addColorStop(0.55, '#0a1228');
  gradient.addColorStop(1, '#1b2745');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A name tag that keeps the same size on screen. */
export function labelSprite(text: string, accent = false): THREE.Sprite {
  const ratio = 3;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `600 ${13 * ratio}px 'Inter Variable', system-ui, sans-serif`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 18 * ratio;
  canvas.height = 24 * ratio;
  ctx.font = font;
  ctx.fillStyle = accent ? '#ffd166' : 'rgba(8,12,22,0.78)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 12 * ratio);
  ctx.fill();
  ctx.fillStyle = accent ? '#1c1400' : '#eef3fb';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + ratio);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, sizeAttenuation: false, fog: false }),
  );
  const height = 0.026;
  sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
  sprite.renderOrder = 10;
  return sprite;
}
