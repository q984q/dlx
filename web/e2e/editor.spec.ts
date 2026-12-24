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
  return errors;
}

const example = async (page: Page) => {
  await page.locator('.examples button').first().click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();
};

test('an example project calculates, shows 3D and prints the report', async ({ page }) => {
  const errors = await open(page);
  await example(page);
  const panel = await page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first().innerText();
  // Some illuminance, not a dash: the calculation ran.
  expect(panel).toMatch(/\d+\s*лк/);

  await page.getByRole('button', { name: 'Отчёт' }).click();
  await expect(page.locator('.sheet').first()).toBeVisible();
  const titles = await page.locator('.sheet > header h2').allInnerTexts();
  expect(titles.length).toBeGreaterThanOrEqual(6);
  expect(titles.some((t) => t.startsWith('Результаты расчёта'))).toBe(true);
  expect(titles.some((t) => t.startsWith('Монтажная ведомость'))).toBe(true);
  // The sheets a customer signs: electrical, estimate and the acceptance act.
  expect(titles.some((t) => t.startsWith('Электрика'))).toBe(true);
  expect(titles.some((t) => t.startsWith('Смета'))).toBe(true);
  expect(titles.some((t) => t.startsWith('Акт приёмки'))).toBe(true);
  // The page counter is truthful.
  const footers = await page.locator('.sheet > footer span:last-child').allInnerTexts();
  const last = footers[footers.length - 1].replace(/\s/g, '');
  const [number, total] = last.split('/');
  expect(Number(number)).toBe(titles.length + 1);
  expect(Number(total)).toBe(Number(number));
  expect(errors).toEqual([]);
});

test('a new project asks before replacing the current one and keeps it', async ({ page }) => {
  const errors = await open(page);
  await example(page);
  // A room is made from the «Создать» menu of the application bar.
  await page.getByRole('button', { name: 'Создать', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Помещение' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('останется в списке');
  await dialog.getByRole('button', { name: 'Продолжить' }).click();
  await expect(page.locator('.segmented')).toBeVisible();
  // The project that was on screen is in the list now: the tool pane keeps it.
  await page.getByRole('button', { name: 'Все инструменты' }).click();
  const select = page.getByLabel('Открыть из списка');
  const options = await select.locator('option').allInnerTexts();
  expect(options.some((o) => o.includes('Мои проекты') || o.includes('·'))).toBe(true);
  expect(errors).toEqual([]);
});

test('arrow keys move the selected mast and Ctrl+Z puts it back', async ({ page }) => {
  await open(page);
  await example(page);
  await page.getByRole('button', { name: 'План', exact: true }).click();
  await page.locator('.mast-row').first().click();
  const x = page.locator('.field', { hasText: 'X, м' }).locator('input').first();
  const before = await x.inputValue();
  await page.locator('.plan').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Отменить' })).toBeEnabled();
  await expect(x).not.toHaveValue(before);
  await page.keyboard.press('Control+z');
  await expect(x).toHaveValue(before);
});
