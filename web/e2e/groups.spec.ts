import { expect, test, type Page } from '@playwright/test';

/** An opened example with six masts and the plan on screen. */
async function openPlan(page: Page) {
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
  await page.getByRole('button', { name: 'План', exact: true }).first().click();
  await expect(page.locator('.plan')).toBeVisible();
  return errors;
}

/** The right column shows one panel at a time: the groups, the masts, the planes or the models. */
const tab = (page: Page, name: string | RegExp) => page.getByRole('tab', { name }).click();

const groups = (page: Page) => page.locator('aside.right .group-row');
const card = (page: Page) => page.locator('aside.right .card', { has: page.locator('h3', { hasText: 'Группы светильников' }) });

test('a scheme is split into groups, hung on a mast and tuned part by part', async ({ page }) => {
  const errors = await openPlan(page);

  // One group per mast: the counts of the group list are the counts of the mast list.
  const masts = await page.locator('aside.right .mast-row').allInnerTexts();
  await tab(page, 'Группы');
  const perMast = masts.map((t) => Number(t.match(/(\d+)\s+прож/)?.[1]));
  await card(page).getByRole('button', { name: 'По мачтам' }).click();
  await expect(groups(page)).toHaveCount(perMast.length);
  const counts = (await groups(page).allInnerTexts()).map((t) => Number(t.split('\n').pop()));
  expect(counts).toEqual(perMast);
  await expect(groups(page).first()).toContainText('Мачта М1');

  // The lamps of one mast hang on another: the first mast loses them, the second gains them.
  await groups(page).first().click();
  await expect(groups(page).first()).toHaveClass(/active/);
  await card(page).locator('.field', { hasText: 'Мачта' }).locator('select').selectOption({ index: 1 });
  await card(page).getByRole('button', { name: 'Прикрепить к мачте' }).click();
  await tab(page, /Мачты|Светильники/);
  await expect(page.locator('aside.right .mast-row')).toHaveCount(perMast.length - 1);
  await expect(page.locator('aside.right .mast-row').first()).toContainText(`${perMast[0] + perMast[1]} прож.`);

  // One step back brings the mast and its lamps.
  await page.keyboard.press('Control+z');
  await expect(page.locator('aside.right .mast-row')).toHaveCount(perMast.length);

  // Laying a group out in a ring leaves the group whole and the picture on the plan.
  await tab(page, 'Группы');
  await groups(page).first().click();
  await card(page).getByRole('button', { name: 'В круг' }).click();
  await expect(groups(page)).toHaveCount(perMast.length);
  await expect(groups(page).first()).toContainText(String(perMast[0]));

  // A beam aimed far off the pitch comes back onto it by itself: the lamp is put at X = 400 m by
  // hand, and the automatic aiming brings the aim point inside the field again.
  await tab(page, /Мачты|Светильники/);
  await page.locator('aside.right .mast-row').first().click();
  await page.locator('aside.right table.lums tbody tr').first().click();
  const aimX = page.getByLabel('Прицел X, м');
  await aimX.fill('400');
  await aimX.press('Enter');
  await expect(aimX).toHaveValue('400');
  await page.getByRole('button', { name: 'все мачты' }).click();
  await tab(page, 'Группы');
  await card(page).getByRole('button', { name: 'Настроить все лучи' }).click();
  await tab(page, /Мачты|Светильники/);
  await page.locator('aside.right .mast-row').first().click();
  await page.locator('aside.right table.lums tbody tr').first().click();
  const fixed = Number((await aimX.inputValue()).replace(',', '.'));
  expect(Math.abs(fixed)).toBeLessThanOrEqual(51);

  expect(errors).toEqual([]);
});

test('adding a mast to the plan does not shift the view under the cursor', async ({ page }) => {
  const errors = await openPlan(page);
  const plan = page.locator('.plan');
  const box = (await plan.boundingBox())!;
  const probe = page.locator('.probe');
  /** The world point under a fixed pixel: a re-fitted view would report another one. */
  const spot = async () => {
    await page.mouse.move(box.x + 60, box.y + 60);
    await expect(probe).toBeVisible();
    const text = await probe.innerText();
    return text.match(/X\s*[-\d.,]+\s*·\s*Y\s*[-\d.,]+/)?.[0] ?? text;
  };
  const before = await spot();

  // A new mast on the plan: the picture grows, the view must stay where it was.
  await page.getByRole('button', { name: 'Мачта на плане' }).click();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('heading', { name: /Мачта М\d+/ })).toBeVisible();
  expect(await spot()).toBe(before);

  expect(errors).toEqual([]);
});
