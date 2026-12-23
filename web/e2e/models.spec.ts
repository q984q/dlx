import { expect, test } from '@playwright/test';

/** A minimal binary glTF: one triangle 5 m by 5 m, no textures — enough to prove the loader works. */
function triangleGlb(): Buffer {
  const positions = new Float32Array([0, 0, 0, 5, 0, 0, 0, 0, 5]);
  const indices = new Uint16Array([0, 1, 2]);
  const bin = Buffer.alloc(44);
  Buffer.from(positions.buffer).copy(bin, 0);
  Buffer.from(indices.buffer).copy(bin, 36);
  const json = {
    asset: { version: '2.0', generator: 'svet-pole test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'triangle' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [5, 0, 5] },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
    ],
    buffers: [{ byteLength: 44 }],
  };
  const padded = (text: string) => {
    const raw = Buffer.from(text, 'utf8');
    return Buffer.concat([raw, Buffer.alloc((4 - (raw.length % 4)) % 4, 0x20)]);
  };
  const jsonChunk = padded(JSON.stringify(json));
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bin.length, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, bin]);
}

test('a ready-made glTF model is loaded, placed and removed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.examples button').first().click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();

  await page.getByRole('tab', { name: '3D-модели' }).click();
  const card = page.locator('.card', { hasText: '3D-модели' }).first();
  await card.locator('input[type=file]').setInputFiles({ name: 'test-triangle.glb', mimeType: 'model/gltf-binary', buffer: triangleGlb() });

  // The panel shows the model and its placement fields.
  await expect(card.locator('.decor b')).toHaveText('test-triangle.glb');
  const x = card.locator('.decor .field', { hasText: 'X, м' }).locator('input');
  await x.fill('12');
  await x.blur();
  await expect(x).toHaveValue('12');

  // The 3D view is alive and nothing complained.
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.view3d-note.models')).toHaveCount(0);

  // Removing it leaves the project without the model.
  await card.locator('.decor button[aria-label^="Убрать"]').click();
  await expect(card.locator('.decor')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a model from the shipped set lands on the site and its credit reaches the report', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.examples button').first().click();

  await page.getByRole('tab', { name: '3D-модели' }).click();
  const card = page.locator('.card', { hasText: '3D-модели' }).first();
  await card.locator('.set-item', { hasText: 'Деревья, высокие' }).click();
  await expect(card.locator('.decor b')).toHaveText('Деревья, высокие');
  // The manifest's scale is applied, so the model is metres and not kit units.
  await expect(card.locator('.decor .field', { hasText: 'Масштаб' }).locator('input')).toHaveValue('10');
  await expect(card.locator('.set-item').first()).toBeVisible();

  // The 3D view draws it without a missing-model note.
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.locator('.view3d-note.models')).toHaveCount(0);

  // The CC0 credit travels with the model into the report.
  await page.getByRole('button', { name: 'Отчёт' }).click();
  await expect(page.locator('.sheet', { hasText: 'Модели сцены' }).first()).toContainText('Kenney');
});
