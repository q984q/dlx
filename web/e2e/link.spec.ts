import { expect, test, type Page } from '@playwright/test';

/** A page that fails the test on any console error: a silent exception is a defect too. */
async function open(page: Page) {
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
  return errors;
}

/** Picks a mast in the project tree; the panel on the right shows its numbers. */
async function pickMast(page: Page, name: string) {
  await page.getByRole('tab', { name: 'Дерево' }).click();
  await page.locator('.tree-row').filter({ hasText: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByLabel('X, м')).toBeVisible();
}

const xOf = async (page: Page, name: string) => {
  await pickMast(page, name);
  return Number((await page.getByLabel('X, м').inputValue()).replace(',', '.'));
};

test('мачты едут вместе, пока включена связка, и по одной, когда выключена', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: 'План', exact: true }).first().click();

  // Two masts are needed: the tree says how many there are.
  await page.getByRole('tab', { name: 'Дерево' }).click();
  const poles = await page.locator('.tree-branch', { hasText: 'Мачты' }).locator('.tree-children .tree-row').count();
  test.skip(poles < 2, 'в первом примере одна мачта');
  // The tree names the planes and the lamps as DIALux does.
  await expect(page.locator('.tree-branch', { hasText: 'Плоскости' }).locator('.tree-children .tree-row').first()).toContainText('лк');

  const first = await xOf(page, 'М1');
  const second = await xOf(page, 'М2');

  // With the switch off, an arrow moves the selected mast alone.
  await page.locator('.plan').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => xOf(page, 'М2')).toBeCloseTo(second + 0.5, 1);
  expect(await xOf(page, 'М1')).toBeCloseTo(first, 1);

  // Turning the link on: the same arrow carries the whole layout.
  await page.getByRole('button', { name: 'Двигать мачты вместе' }).click();
  await page.getByRole('tab', { name: 'Дерево' }).click();
  await page.locator('.tree-row').filter({ hasText: /^М2/ }).first().click();
  const before = { first: await xOf(page, 'М1'), second: await xOf(page, 'М2') };
  await page.locator('.plan').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => xOf(page, 'М2')).toBeCloseTo(before.second + 0.5, 1);
  expect(await xOf(page, 'М1')).toBeCloseTo(before.first + 0.5, 1);
  await expect(page.locator('.hint.link')).toBeVisible();

  // The switch stays where it was left after a reload: it is a way of working.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: 'Двигать мачты вместе' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('состав отчёта выбирается галочками, как в DIALux, и листы сходятся с числом листов', async ({ page }) => {
  const errors = await open(page);
  await page.getByRole('button', { name: 'Отчёт' }).click();
  await expect(page.locator('.sheet').first()).toBeVisible();
  const before = await page.locator('.sheet > header h2').allInnerTexts();
  expect(before.some((t) => t.startsWith('Цветные градации'))).toBe(true);

  await page.getByRole('button', { name: 'Состав' }).click();
  const dialog = page.getByRole('dialog', { name: 'Состав отчёта' });
  await expect(dialog).toBeVisible();
  // The summary is the report itself: its box cannot be cleared.
  await expect(dialog.getByRole('checkbox', { name: 'Резюме' })).toBeDisabled();

  for (const name of ['График значений (E)', 'Изолинии (E)', 'Значения точек (E)']) {
    await dialog.locator('.output-row', { hasText: name }).click();
  }
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(dialog).toBeHidden();

  const titles = await page.locator('.sheet > header h2').allInnerTexts();
  for (const name of ['График значений (E)', 'Изолинии (E)', 'Значения точек (E)']) {
    expect(titles.some((t) => t.startsWith(name))).toBe(true);
  }
  // Every picture has its sheet, and the footer counts them truthfully.
  const footers = await page.locator('.sheet > footer span:last-child').allInnerTexts();
  const last = footers[footers.length - 1].replace(/\s/g, '');
  const [number, total] = last.split('/').map(Number);
  expect(number).toBe(titles.length + 1);
  expect(total).toBe(number);

  // The choice is remembered: it belongs to the browser, not to the project.
  await page.getByRole('button', { name: /К проекту/ }).click();
  await page.getByRole('button', { name: 'Отчёт' }).click();
  await expect(page.locator('.sheet').first()).toBeVisible();
  expect((await page.locator('.sheet > header h2').allInnerTexts()).some((t) => t.startsWith('График значений'))).toBe(true);
  expect(errors).toEqual([]);
});
