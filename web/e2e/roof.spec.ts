import { expect, test, type Page } from '@playwright/test';

/** A room with a pitched roof: the panel, the hanging lamps, the plan and the report. */
async function openRoom(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Новое помещение' }).first().click();
  await expect(page.locator('aside.left .card', { hasText: 'ПОМЕЩЕНИЕ' }).first()).toBeVisible();
  return errors;
}

test('a room gets a pitched roof that the numbers, the lamps and the report follow', async ({ page }) => {
  const errors = await openRoom(page);
  const card = page.locator('aside.left .card', { has: page.locator('h3', { hasText: 'Помещение' }) });

  // The lamp rows first, on a flat ceiling: all of them at one height.
  await card.getByRole('button', { name: 'Расставить' }).click();
  const heights = async () => {
    const rows = await page.locator('aside.right .mast-row').allInnerTexts();
    // «C1 1свет. · 3,1 м» — the height is the figure before the first «м».
    return new Set(rows.map((r) => r.match(/·\s*([\d.,]+)\s*м/)?.[1]).filter((v): v is string => !!v));
  };
  expect((await heights()).size).toBe(1);

  // A two-slope roof with a ridge along the length.
  await card.getByLabel('Тип крыши').selectOption('gable');
  await expect(card).toContainText('двускатная');
  await expect(card.locator('.metric', { hasText: 'Средняя высота' })).toBeVisible();
  await card.getByRole('button', { name: 'Расставить' }).click();

  // «По скату»: the rows under the ridge hang higher than the rows by the walls.
  await expect.poll(async () => (await heights()).size).toBeGreaterThan(1);

  // The pitch is editable both ways: rise in metres and angle in degrees.
  const rise = card.locator('.field', { hasText: 'Подъём, м' }).locator('input');
  await rise.fill('3');
  await rise.press('Enter');
  await expect(card).toContainText('двускатная');

  // The plan draws the ridge line, the report says which roof it is.
  await page.locator('.segmented.pages button', { hasText: 'План' }).click();
  await expect(page.locator('.plan canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Отчёт' }).click();
  await expect(page.locator('.sheet', { hasText: 'Крыша — двускатная' }).first()).toBeVisible();

  expect(errors).toEqual([]);
});
