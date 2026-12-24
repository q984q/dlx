import { expect, test } from '@playwright/test';

test('a ready-made object arrives with its sizes, its norm and its surface texture', async ({ page }) => {
  const errors: string[] = [];
  const textures: { url: string; status: number }[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.url().includes('/textures/')) textures.push({ url: r.url(), status: r.status() });
  });

  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.examples button').first().click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();

  await page.getByRole('tab', { name: 'Шаблоны' }).click();
  const card = page.locator('.card', { hasText: 'Готовые объекты' }).first();
  await card.locator('select').first().selectOption({ label: 'Хоккейная площадка 60 × 30' });
  // The card reads its own sizes and level from the template before anything is created.
  await expect(card.locator('.template-spec')).toContainText('60 × 30 × 10');
  await expect(card.locator('.template-spec')).toContainText('500 лк');
  await card.getByRole('button', { name: 'Создать объект' }).click();
  const confirm = page.locator('.ask button', { hasText: 'Продолжить' });
  if (await confirm.count()) await confirm.click();

  // The project is now the rink: a room, its size in the panel, its own norm.
  await expect(page.locator('.sidebar, aside').first()).toContainText('Хоккейная площадка 60 × 30');
  await expect(page.locator('.card', { hasText: 'ПОМЕЩЕНИЕ' }).first()).toContainText('60');
  await expect(page.getByRole('button', { name: '3D', exact: true })).toBeVisible();

  // The ice texture is fetched from the program itself, not from the internet.
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(2000);
  const ice = textures.find((t) => t.url.endsWith('/textures/ice.png'));
  expect(ice, 'текстура льда не запрошена').toBeDefined();
  expect(ice!.status).toBe(200);

  // No model file for this browser: the view says so instead of pretending.
  await expect(page.locator('.view3d-note.models')).toContainText('Ледовая арена');
  expect(errors).toEqual([]);
});
