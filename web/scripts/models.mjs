#!/usr/bin/env node
/**
 * Ready-made models for the site: check a .glb and fetch the curated set.
 *
 *   node web/scripts/models.mjs check web/public/models/*.glb
 *   node web/scripts/models.mjs fetch            # downloads the whole catalogue into web/public/models/sets
 *   node web/scripts/models.mjs fetch vinish     # only one source
 *
 * A .glb is a small binary container: 12-byte header, a JSON chunk and a binary chunk. Everything
 * this file prints — triangles, size in metres — comes from that JSON, so nothing has to be opened in
 * a 3D editor to know whether a model is a stadium or a pebble.
 */
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const MODELS = join(ROOT, "web", "public", "models");

/** The curated set: what a lighting project actually needs, from sources that allow redistribution. */
export const CATALOGUE = {
  vinish: {
    title: "vinish.dev — стадионы и арены",
    licence: "CC BY 4.0",
    credit: (m) =>
      `«${m}» by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0`,
    base: "https://vinish-models.pages.dev/stadiums-and-arenas/",
    files: [
      ["football-stadium.glb", "Футбольная чаша 182,20 × 144,20 × 29,50 м"],
      ["athletics-stadium.glb", "Легкоатлетический стадион"],
      ["indoor-arena.glb", "Крытая арена 112,20 × 97,44 × 26,96 м"],
      ["ice-hockey-arena.glb", "Ледовая арена"],
      ["covered-grandstand.glb", "Крытая трибуна 62 × 19,05 × 22,93 м"],
      ["standing-terrace.glb", "Терраса 30,10 × 8,46 × 5,15 м"],
      ["floodlight-tower.glb", "Мачта с 24 прожекторами, 45,80 м"],
      ["giant-screen.glb", "Видеоэкран"],
      ["turnstile.glb", "Турникет"],
      ["players-tunnel.glb", "Тоннель игроков"],
    ],
  },
  polyhaven: {
    title: "Poly Haven — предметы и окружение",
    licence: "CC0",
    credit: (m) => `«${m}» by Poly Haven (https://polyhaven.com/), CC0`,
    // Poly Haven serves glTF from its own API; the files are picked by hand and named here.
    base: "https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/",
    files: [
      ["tree_small_02/tree_small_02_1k.gltf", "Дерево"],
      ["fence_02/fence_02_1k.gltf", "Ограждение"],
    ],
  },
};

/** Header + JSON chunk of a .glb. Throws when the file is not a glTF binary. */
export function parseGlb(buffer) {
  if (buffer.byteLength < 20 || buffer.readUInt32LE(0) !== 0x46546c67)
    throw new Error("не .glb: нет сигнатуры glTF");
  const version = buffer.readUInt32LE(4);
  const length = buffer.readUInt32LE(8);
  if (length !== buffer.byteLength)
    throw new Error(
      `файл обрезан: в заголовке ${length} Б, на диске ${buffer.byteLength} Б`,
    );
  const jsonLength = buffer.readUInt32LE(12);
  const jsonType = buffer.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error("первый блок не JSON");
  const json = JSON.parse(
    buffer.subarray(20, 20 + jsonLength).toString("utf8"),
  );
  return { version, json };
}

const mult = (a, b) => {
  const out = new Array(16).fill(0);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++)
      for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
};
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (qy * qy + qz * qz)) * sx,
    2 * (qx * qy + qz * qw) * sx,
    2 * (qx * qz - qy * qw) * sx,
    0,
    2 * (qx * qy - qz * qw) * sy,
    (1 - 2 * (qx * qx + qz * qz)) * sy,
    2 * (qy * qz + qx * qw) * sy,
    0,
    2 * (qx * qz + qy * qw) * sz,
    2 * (qy * qz - qx * qw) * sz,
    (1 - 2 * (qx * qx + qy * qy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}
const apply = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

/** What the file contains: meshes, triangles, and the box the model occupies, in its own metres. */
export function describeGlb(buffer) {
  const { version, json } = parseGlb(buffer);
  const scenes = json.scenes ?? [];
  const meshes = json.meshes ?? [];
  const accessors = json.accessors ?? [];
  let triangles = 0;
  for (const mesh of meshes) {
    for (const primitive of mesh.primitives ?? []) {
      const position = accessors[primitive.attributes?.POSITION ?? -1];
      const count =
        primitive.indices !== undefined
          ? (accessors[primitive.indices]?.count ?? 0)
          : (position?.count ?? 0);
      triangles += Math.floor(count / 3);
    }
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const visit = (index, parent) => {
    const node = json.nodes?.[index];
    if (!node) return;
    const world = mult(parent, nodeMatrix(node));
    if (node.mesh !== undefined) {
      for (const primitive of meshes[node.mesh]?.primitives ?? []) {
        const accessor = accessors[primitive.attributes?.POSITION ?? -1];
        if (!accessor?.min || !accessor?.max) continue;
        for (let i = 0; i < 8; i++) {
          const corner = [
            i & 1 ? accessor.max[0] : accessor.min[0],
            i & 2 ? accessor.max[1] : accessor.min[1],
            i & 4 ? accessor.max[2] : accessor.min[2],
          ];
          const p = apply(world, corner);
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], p[k]);
            max[k] = Math.max(max[k], p[k]);
          }
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  const roots = scenes[0]?.nodes ?? (json.nodes ?? []).map((_, i) => i);
  for (const root of roots) visit(root, IDENTITY);
  const size =
    max[0] === -Infinity
      ? null
      : max.map((v, k) => Math.round((v - min[k]) * 100) / 100);
  return {
    version,
    meshes: meshes.length,
    materials: (json.materials ?? []).length,
    textures: (json.textures ?? []).length,
    triangles,
    size,
    animated: (json.animations ?? []).length,
  };
}

const fmt = (d) => (d.size ? `${d.size.join(" × ")} м` : "размер не указан");

async function check(paths) {
  let bad = 0;
  for (const path of paths) {
    try {
      const info = await stat(path);
      const buffer = await readFile(path);
      const d = describeGlb(buffer);
      console.log(
        `${basename(path).padEnd(34)} ${(info.size / 1024).toFixed(0).padStart(5)} КБ · ${d.triangles.toLocaleString("ru-RU").padStart(7)} треуг · ${fmt(d)}${d.animated ? " · анимация" : ""}`,
      );
    } catch (error) {
      bad++;
      console.log(`${basename(path).padEnd(34)} ✗ ${error.message}`);
    }
  }
  return bad;
}

/**
 * Adds a downloaded set to public/models/manifest.json, so the panel offers it like the built-in kit.
 * Sizes come from the file itself, not from the web page: a model whose author says 29 m is 29 m here.
 */
export function mergeManifest(manifest, id, source, entries) {
  const set = {
    id,
    title: source.title,
    licence: source.licence,
    credit: source.credit("модель"),
    models: entries.map(({ file, name, size, scale }) => ({
      file: `sets/${id}/${file}`,
      name,
      scale,
      size,
    })),
  };
  return {
    ...manifest,
    sets: [...(manifest.sets ?? []).filter((s) => s.id !== id), set],
  };
}

export async function fetchSource(name, source, modelsDir = MODELS) {
  const dir = join(modelsDir, "sets", name);
  await mkdir(dir, { recursive: true });
  const credits = [];
  const entries = [];
  for (const [file, title] of source.files) {
    const target = join(dir, basename(file));
    try {
      const response = await fetch(source.base + file);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const d = describeGlb(buffer);
      await writeFile(target, buffer);
      entries.push({ file: basename(file), name: title, size: d.size ? `${d.size.join(" × ")} м` : undefined, scale: 1 });
      credits.push(`- \`${basename(file)}\` — ${title} — ${fmt(d)} — ${source.credit(title)}`);
      console.log(
        `✓ ${basename(file).padEnd(30)} ${(buffer.byteLength / 1024).toFixed(0)} КБ · ${d.triangles} треуг · ${fmt(d)}`,
      );
    } catch (error) {
      credits.push(`- \`${basename(file)}\` — ${title} — не скачано: ${error.message}`);
      console.log(`✗ ${basename(file).padEnd(30)} ${error.message}`);
    }
  }
  await writeFile(
    join(dir, "CREDITS.md"),
    `# ${source.title}\n\nЛицензия: ${source.licence}\n\n${credits.join("\n")}\n`,
  );
  // What actually arrived goes into the panel's manifest: a file that failed must not be offered.
  if (entries.length) {
    const manifestPath = join(modelsDir, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    await writeFile(manifestPath, `${JSON.stringify(mergeManifest(manifest, name, source, entries), null, 2)}\n`);
    console.log(`набор «${source.title}» добавлен в панель: ${entries.length} моделей`);
  }
  return entries.length;
}

// Importable: the tests use describeGlb to check every shipped model, so the CLI runs only as a program.
const run = async () => {
  const [, , command = "check", ...rest] = process.argv;
  if (command === "fetch") {
    const names = rest.length ? rest : Object.keys(CATALOGUE);
    for (const name of names) {
      const source = CATALOGUE[name];
      if (!source) {
        console.log(
          `нет такого набора: ${name}. Есть: ${Object.keys(CATALOGUE).join(", ")}`,
        );
        process.exit(1);
      }
      console.log(`\n${source.title} — ${source.licence}`);
      await fetchSource(name, source);
    }
    console.log(
      `\nМодели лежат в ${MODELS}/sets. Указание авторства — в CREDITS.md рядом с файлами,`,
    );
    console.log(
      "оно попадает в отчёт автоматически, если модель добавлена на сцену.",
    );
  } else {
    const paths = rest.length ? rest : [];
    if (!paths.length) {
      console.log(
        "укажите файлы: node web/scripts/models.mjs check web/public/models/*.glb",
      );
      process.exit(1);
    }
    const bad = await check(paths);
    process.exit(bad ? 1 : 0);
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run();
