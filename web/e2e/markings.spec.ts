import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const digest = async (page: Page) =>
  createHash('md5')
    .update(await page.locator('.paper').screenshot())
    .digest('hex');

test('every object carries its own underlay: a rink, a court, a pool — not always a football pitch', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.examples button').first().click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();

  // A basketball hall comes with the underlay of basketball, and the panel says so.
  await page.getByRole('tab', { name: 'Шаблоны' }).click();
  const card = page.locator('.card', { hasText: 'Готовые объекты' }).first();
  await card.getByLabel('Объект').selectOption({ label: 'Баскетбольный зал 28 × 15' });
  await card.getByRole('button', { name: 'Создать объект' }).click();
  const confirm = page.locator('.ask button', { hasText: 'Продолжить' });
  if (await confirm.count()) await confirm.click();
  await expect(page.getByRole('heading', { name: /^Светильники \(/ })).toBeVisible();
  await page.getByRole('button', { name: 'План', exact: true }).first().click();
  await expect(page.locator('.paper')).toBeVisible();

  const marking = page.getByLabel('Разметка объекта');
  await expect(marking).toHaveValue('basketball');

  // The lines on the plan are the lines of the chosen game: another underlay is another drawing.
  const basketball = await digest(page);
  await marking.selectOption('volleyball');
  await expect.poll(() => digest(page)).not.toBe(basketball);
  const volleyball = await digest(page);
  await marking.selectOption('ice-hockey');
  await expect.poll(() => digest(page)).not.toBe(volleyball);
  const rink = await digest(page);
  // «Без разметки» leaves the floor empty — a different picture again.
  await marking.selectOption('none');
  await expect.poll(() => digest(page)).not.toBe(rink);

  // The same underlay is painted on the floor in 3D.
  await page.getByRole('button', { name: '3D', exact: true }).first().click();
  await expect(page.locator('.view3d canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.view3d')).toBeVisible();

  expect(errors).toEqual([]);
});

test('a football pitch keeps its own markings, an athletics stadium its lanes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.examples button').first().click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'План', exact: true }).first().click();
  const marking = page.getByLabel('Разметка объекта');
  // An imported DIALux project has no sport: it is a football pitch, as it always was.
  await expect(marking).toHaveValue('football');
  const pitch = await digest(page);
  await marking.selectOption('athletics');
  await expect.poll(() => digest(page)).not.toBe(pitch);

  await page.getByRole('tab', { name: 'Шаблоны' }).click();
  const card = page.locator('.card', { hasText: 'Готовые объекты' }).first();
  await card.getByLabel('Объект').selectOption({ label: 'Легкоатлетический стадион 400 м' });
  await card.getByRole('button', { name: 'Создать объект' }).click();
  const confirm = page.locator('.ask button', { hasText: 'Продолжить' });
  if (await confirm.count()) await confirm.click();
  await page.getByRole('button', { name: 'План', exact: true }).first().click();
  await expect(page.getByLabel('Разметка объекта')).toHaveValue('athletics');
  expect(errors).toEqual([]);
});
