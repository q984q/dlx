import { expect, test } from '@playwright/test';

test('the scheme, the glare check and the mirroring are in the panel, not only in the code', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('.examples button').first().click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();

  await page.getByRole('tab', { name: 'Шаблоны' }).click();
  const card = page.locator('.card', { hasText: 'Готовые объекты' }).first();
  await card.locator('select').first().selectOption({ label: 'Поле 105 × 68, клубные матчи' });
  // The card names the arrangement the trade uses for a club ground, not just "masts".
  await expect(card.locator('.template-spec')).toContainText('по длинным сторонам');
  await expect(card.locator('.template-spec')).toContainText('GR');
  // The angle from the centre to the lowest floodlight stays on the card as a number.
  await expect(card.locator('.template-spec')).toContainText('с центра');
  await expect(card.locator('.template-spec')).toContainText('°');

  // Behind the stands is a choice, and the card says what it does before anything is built.
  const behind = card.locator('input[type=checkbox]').first();
  await behind.check();
  await expect(card).toContainText('за трибунами 4');
  await behind.uncheck();
  await expect(card).toContainText('перед трибунами');

  // Mirroring: the whole installation, then a single mast's aims from its own card.
  await page.getByRole('tab', { name: /Мачты|Светильники/ }).click();
  await expect(page.getByRole('button', { name: 'Все на другую боковую' })).toBeVisible();
  const before = await page.locator('.mast-row').count();
  expect(before).toBeGreaterThan(0);
  await page.locator('.card', { hasText: 'Мачты (' }).getByRole('button', { name: 'Все на другую половину' }).click();
  await expect(page.locator('.mast-row')).toHaveCount(before * 2);
  // A single mast's aims turn over without a copy appearing.
  await page.locator('.mast-row').first().click();
  await expect(page.getByRole('heading', { name: /Мачта М\d+/ })).toBeVisible();
  await page.getByRole('button', { name: 'Отразить прицелы' }).click();
  await page.getByRole('button', { name: 'все мачты' }).click();
  await expect(page.locator('.mast-row')).toHaveCount(before * 2);

  expect(errors).toEqual([]);
});
