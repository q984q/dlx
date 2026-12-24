#!/usr/bin/env node
/**
 * Surfaces for the site: tileable texture PNGs, painted by code so the pack needs no download and
 * carries no third-party licence. The program uses the same tiles in its 3D view (public/textures),
 * so what a user sees on screen is what they can hand to someone else.
 *
 *   node web/scripts/textures.mjs           # writes web/public/textures/*.png + manifest.json
 *   node web/scripts/textures.mjs --size 1024
 *
 * Every tile is square and seamless: the generator paints in tile units and wraps the edges.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..', '..');
const OUT = join(ROOT, 'web', 'public', 'textures');

const sizeArg = process.argv.indexOf('--size');
const SIZE = sizeArg > 0 ? Number(process.argv[sizeArg + 1]) || 512 : 512;

/* ---------- PNG ---------- */
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
};
/** RGBA pixels → PNG. One filter byte per scanline (0 = none), deflate does the rest. */
export function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- painting helpers ---------- */
const random = (seed) => {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
};

/** A soft value-noise field on a wrapped lattice, so the tile is seamless. */
function wrappedNoise(seed, cells) {
  const next = random(seed);
  const grid = Array.from({ length: cells * cells }, () => next());
  const at = (i, j) => grid[((j % cells) + cells) % cells * cells + (((i % cells) + cells) % cells)];
  const smooth = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = smooth(x - i);
    const fy = smooth(y - j);
    const a = at(i, j) * (1 - fx) + at(i + 1, j) * fx;
    const b = at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx;
    return a * (1 - fy) + b * fy;
  };
}

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));

/* ---------- the tiles ---------- */
export const TILES = [
  {
    id: 'grass',
    name: 'Газон с полосами кошения',
    tile: 12,
    what: 'футбольное поле, тренировочная площадка',
    setup() {
      const grain = wrappedNoise(11, 32);
      const tuft = wrappedNoise(23, 128);
      return (u, v) => {
        // Mowing stripes run across the tile: eight bands, cut alternately light and dark.
        const band = Math.floor(v * 8) % 2;
        const base = mix(hex('#2e6a2a'), hex('#3f8c37'), band ? 0.85 : 0.25);
        return mix(base, hex('#5aa04a'), grain(u, v) * 0.18 + tuft(u, v) * 0.12);
      };
    },
  },
  {
    id: 'tartan',
    name: 'Тартан беговых дорожек',
    tile: 8,
    what: 'легкоатлетические дорожки',
    setup() {
      const cloth = wrappedNoise(31, 24);
      const grit = wrappedNoise(41, 96);
      return (u, v) => mix(mix(hex('#8f3b2e'), hex('#a4493a'), cloth(u, v)), hex('#c9705e'), grit(u, v) * 0.3);
    },
  },
  {
    id: 'ice',
    name: 'Лёд катка',
    tile: 16,
    what: 'хоккейная площадка',
    setup() {
      const chill = wrappedNoise(53, 16);
      return (u, v) => {
        const base = mix(hex('#dce8f2'), hex('#eef6fb'), chill(u, v));
        // Fine skate scratches: a few near-vertical bright lines.
        const scratch = Math.abs(Math.sin((u * 61 + v * 7) * Math.PI * 2)) ** 24;
        return mix(base, hex('#ffffff'), scratch * 0.5);
      };
    },
  },
  {
    id: 'parquet',
    name: 'Паркет спортивного зала',
    tile: 6,
    what: 'зал, баскетбол, волейбол, гандбол',
    setup() {
      const grain = wrappedNoise(67, 64);
      return (u, v) => {
        // Six plank rows per tile, grain along them.
        const row = Math.floor(v * 6) % 2;
        const plank = mix(hex('#a9793f'), hex('#c08f52'), row ? 0.6 : 0.3);
        const g = grain(u + Math.floor(v * 6) * 0.17, v);
        const seam = Math.abs((v * 6) % 1 - 0.5) > 0.47 ? 0.35 : 0;
        return mix(mix(plank, hex('#7a5527'), g * 0.35), hex('#5c401e'), seam);
      };
    },
  },
  {
    id: 'asphalt',
    name: 'Асфальт',
    tile: 10,
    what: 'площадка, проезд, стоянка',
    setup() {
      const dust = wrappedNoise(71, 16);
      const stone = wrappedNoise(83, 160);
      return (u, v) => mix(mix(hex('#33363b'), hex('#43474d'), dust(u, v)), hex('#6b7078'), stone(u, v) ** 3 * 0.6);
    },
  },
  {
    id: 'concrete',
    name: 'Бетон трибун',
    tile: 8,
    what: 'трибуны, стены, основания мачт',
    setup() {
      const tone = wrappedNoise(97, 12);
      const speck = wrappedNoise(103, 128);
      return (u, v) => {
        const base = mix(hex('#8b8f96'), hex('#a4a8ae'), tone(u, v));
        // Panel joints every half tile.
        const joint = Math.min(Math.abs((u * 2) % 1 - 0.5), Math.abs((v * 2) % 1 - 0.5)) > 0.495 ? 0.3 : 0;
        return mix(mix(base, hex('#c4c8cd'), speck(u, v) * 0.35), hex('#6d7177'), joint);
      };
    },
  },
];

export function paintTile(tile, size = SIZE) {
  const rgba = new Uint8Array(size * size * 4);
  const paint = tile.setup();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = paint((x + 0.5) / size, (y + 0.5) / size);
      const o = (y * size + x) * 4;
      rgba[o] = clamp255(r);
      rgba[o + 1] = clamp255(g);
      rgba[o + 2] = clamp255(b);
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

const run = async () => {
  await mkdir(OUT, { recursive: true });
  const manifest = { note: 'Тайлы поверхностей, нарисованы кодом (web/scripts/textures.mjs). Лицензия CC0: чужого ничего нет.', size: SIZE, tiles: [] };
  for (const tile of TILES) {
    const file = `${tile.id}.png`;
    await writeFile(join(OUT, file), encodePng(SIZE, SIZE, paintTile(tile)));
    manifest.tiles.push({ id: tile.id, file, name: tile.name, what: tile.what, metres: tile.tile });
    console.log(`✓ ${file.padEnd(14)} ${tile.name} · тайл ${tile.tile} м`);
  }
  await writeFile(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\n${TILES.length} текстур в ${OUT}`);
};

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await run();
