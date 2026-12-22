import { readFileSync, existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeGlb } from '../scripts/models.mjs';
import { addDecor, moveDecor } from '../src/project/decor';
import { newProject } from '../src/project/edit';
import { TYPICAL } from '../src/design/library';

const MODELS = new URL('../public/models/', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(`${MODELS}manifest.json`, 'utf8')) as {
  sets: { title: string; licence: string; credit: string; models: { file: string; name: string; scale: number }[] }[];
};

describe('ready-made model sets', () => {
  it('lists only files that are actually shipped', () => {
    for (const set of manifest.sets) {
      for (const model of set.models) {
        const path = `${MODELS}${model.file}`;
        expect(existsSync(path), `${model.file} отсутствует`).toBe(true);
        expect(statSync(path).size).toBeGreaterThan(1000);
      }
    }
  });

  it('every model is a valid glTF binary of a plausible size in metres', () => {
    for (const set of manifest.sets) {
      for (const model of set.models) {
        const info = describeGlb(readFileSync(`${MODELS}${model.file}`));
        expect(info.triangles, model.file).toBeGreaterThan(10);
        expect(info.size, model.file).not.toBeNull();
        // Placed with the manifest's scale, every model is between a metre and a stadium across.
        const longest = Math.max(...info.size!.map((v: number) => v * model.scale));
        expect(longest, `${model.file}: ${info.size} × ${model.scale}`).toBeGreaterThan(1);
        expect(longest, `${model.file}: ${info.size} × ${model.scale}`).toBeLessThan(250);
      }
    }
  });

  it('keeps the credit line with the model, and the report gets it from there', () => {
    const set = manifest.sets[0];
    const model = set.models[0];
    const project = newProject(105, 68, [TYPICAL[0]]);
    const withModel = addDecor(project, { key: 'k', name: model.name, scale: model.scale, licence: set.licence, credit: set.credit }).project;
    expect(withModel.decor![0]).toMatchObject({ name: model.name, licence: set.licence, credit: set.credit, scale: model.scale });
    // A model added by hand has no licence, and the report says so instead of inventing one.
    const own = addDecor(project, { key: 'k2', name: 'my.glb' }).project;
    expect(own.decor![0].credit).toBeUndefined();
    expect(moveDecor(withModel, withModel.decor![0].id, { scale: 2 }).decor![0].credit).toBe(set.credit);
  });
});

describe('fetching a set from the web', () => {
  it('downloads, checks, credits and registers only the files that arrived', async () => {
    const { createServer } = await import('node:http');
    const { mkdtemp, readFile: read, readdir, rm, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { fetchSource } = await import('../scripts/models.mjs');

    const dir = await mkdtemp(join(tmpdir(), 'models-'));
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({ sets: [] }));
    const stand = readFileSync(`${MODELS}kenney-building-small-c.glb`);
    const server = createServer((req, res) => {
      // One file exists, the other 404s: the set must keep the first and complain about the second.
      if (req.url === '/set/stand.glb') {
        res.writeHead(200, { 'content-type': 'model/gltf-binary' }).end(stand);
      } else {
        res.writeHead(404).end('no');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const added = await fetchSource(
        'stadium',
        {
          title: 'Тестовый набор',
          licence: 'CC BY 4.0',
          credit: (m: string) => `«${m}» by test, CC BY 4.0`,
          base: `http://127.0.0.1:${port}/set/`,
          files: [
            ['stand.glb', 'Трибуна'],
            ['missing.glb', 'Мачта'],
          ],
        },
        dir,
      );
      expect(added).toBe(1);

      const files = await readdir(join(dir, 'sets', 'stadium'));
      expect(files.sort()).toEqual(['CREDITS.md', 'stand.glb']);

      const credits = await read(join(dir, 'sets', 'stadium', 'CREDITS.md'), 'utf8');
      expect(credits).toContain('Трибуна');
      expect(credits).toContain('«Трибуна» by test, CC BY 4.0');
      expect(credits).toContain('missing.glb');
      expect(credits).toContain('не скачано');

      const manifest = JSON.parse(await read(join(dir, 'manifest.json'), 'utf8'));
      expect(manifest.sets).toHaveLength(1);
      expect(manifest.sets[0]).toMatchObject({ id: 'stadium', licence: 'CC BY 4.0' });
      expect(manifest.sets[0].models).toHaveLength(1);
      // The path is relative to public/models, and the size came from the file, not from the page.
      expect(manifest.sets[0].models[0]).toMatchObject({ file: 'sets/stadium/stand.glb', name: 'Трибуна', scale: 1 });
      expect(manifest.sets[0].models[0].size).toMatch(/× .* м$/);
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
