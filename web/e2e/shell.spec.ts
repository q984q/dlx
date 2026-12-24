import { expect, test, type Page } from '@playwright/test';

/** The viewer shell: three panes, the rail by the sheet, the create menu. */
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

test('the shell switches panes, hides them, zooms the sheet and asks before a new project', async ({ page }) => {
  const errors = await open(page);

  // «Все инструменты» keeps every action, «Документы» — what leaves the program.
  await page.getByRole('button', { name: 'Все инструменты' }).click();
  await expect(page.locator('.pane-head h2')).toHaveText('Все инструменты');
  await expect(page.getByLabel('Открыть из списка')).toBeVisible();
  await page.getByRole('button', { name: 'Документы' }).click();
  await expect(page.locator('.pane-head h2')).toHaveText('Документы');
  await page.getByRole('button', { name: 'Проект', exact: true }).click();
  await expect(page.locator('.card', { hasText: 'ОСВЕЩЁННОСТЬ' }).first()).toBeVisible();

  // Hiding the pane gives the sheet the whole width, and the category opens it again.
  const desk = () => page.locator('.desk').boundingBox();
  const before = (await desk())!.width;
  await page.locator('.pane-head button[aria-label="Скрыть панель"]').click();
  await expect(page.locator('aside.left')).toHaveCount(0);
  expect((await desk())!.width).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Проект', exact: true }).click();
  await expect(page.locator('aside.left')).toBeVisible();

  // The rail zooms the real sheet, not a stretched picture; the status bar repeats it.
  await page.getByRole('button', { name: 'Крупнее' }).click();
  await expect(page.locator('.statusbar .pct')).toHaveText('125 %');
  await page.getByRole('button', { name: 'Вписать в окно' }).click();
  await expect(page.locator('.statusbar .pct')).toHaveText('100 %');

  // A new project is made from «Создать» and asks before replacing the open one.
  await page.getByRole('button', { name: 'Создать', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Новая площадка' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(page.locator('.doc-tab')).toContainText('123Проект1');

  expect(errors).toEqual([]);
});
