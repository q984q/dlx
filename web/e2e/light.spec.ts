import { expect, test } from '@playwright/test';

test('a room gets a UGR figure, a UGR check and its yearly energy bill', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Новое помещение' }).first().click();

  const room = page.locator('aside.left .card', { has: page.locator('h3', { hasText: 'Помещение' }) });
  await expect(room).toBeVisible();
  await room.getByRole('button', { name: 'Расставить' }).click();

  // UGR of the layout, not a dash: the figure is calculated as soon as there are luminaires.
  const ugr = room.locator('.metric', { hasText: 'UGR' });
  await expect(ugr).toContainText('UGR');
  await expect(ugr.locator('b')).not.toHaveText('—');

  // The norm of the room brings its EN 12464-1 limit into the check list.
  const check = page.locator('aside.left .card', { hasText: 'Проверка по норме' });
  await check.getByLabel('Норма освещения').selectOption('in-office');
  const row = check.locator('.checks li', { hasText: 'UGR' });
  await expect(row).toContainText('≤ 19');
  await expect(row.locator('b')).not.toHaveText('…');

  // Energy: power, yearly kilowatt-hours and a bill at the tariff.
  const energy = page.locator('aside.left .card', { hasText: 'Энергия' });
  await expect(energy).toContainText('кВт·ч в год');
  await expect(energy).toContainText('Счёт в год');
  await expect(energy).toContainText('LENI');
  const kwh = await energy.locator('.metric', { hasText: 'кВт·ч в год' }).locator('b').textContent();
  expect(Number((kwh ?? '').replace(/\s/g, ''))).toBeGreaterThan(0);

  // Emergency lighting of EN 1838: the escape route and the anti-panic area appear with a share.
  const emergency = page.locator('aside.left .card', { hasText: 'Аварийное освещение' });
  const share = emergency.locator('.field', { hasText: 'Аварийный поток' }).locator('input');
  await share.fill('10');
  await share.press('Enter');
  await expect(emergency.locator('.metric', { hasText: 'Путь, мин' })).toBeVisible();
  await expect(emergency).toContainText('/ 1');
  await expect(emergency).toContainText('/ 0,5');
  await expect(emergency.locator('.result')).toContainText(/выполняется/);

  expect(errors).toEqual([]);
});
