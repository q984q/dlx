import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const digest = async (page: Page) =>
  createHash('md5')
    .update(await page.locator('.paper').screenshot())
    .digest('hex');

/**
 * Screen position of a point on the plan, read from the probe under the cursor: the sheet re-centres
 * itself as the panel grows, so a point measured before a plane was made is no longer the same point.
 */
const calibrate = async (page: Page) => {
  const probe = async (dx: number, dy: number) => {
    const box = (await page.locator('.plan canvas').first().boundingBox())!;
    const x = box.x + box.width / 2 + dx;
    const y = box.y + box.height / 2 + dy;
    await page.mouse.move(x, y);
    const text = await page.locator('.probe').innerText();
    const [wx, wy] = text
      .match(/X\s*(-?[\d.,]+)\s*·\s*Y\s*(-?[\d.,]+)/)!
      .slice(1)
      .map((v) => Number(v.replace(',', '.')));
    return { x, y, wx, wy };
  };
  const a = await probe(-100, -100);
  const b = await probe(150, 120);
  const scale = Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(b.wx - a.wx, b.wy - a.wy);
  return (wx: number, wy: number) => ({ x: a.x + (wx - a.wx) * scale, y: a.y - (wy - a.wy) * scale });
};

/** The card of the calculation planes, found by its heading rather than by the order of cards. */
const planeCard = (page: Page) =>
  page.locator('section.card', { has: page.getByRole('heading', { name: 'Плоскости', exact: true }) }).first();

test('a plane is drawn on the plan, sized by numbers, measured and removed', async ({ page }) => {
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

  await page.getByRole('tab', { name: 'Шаблоны' }).click();
  const templates = page.locator('.card', { hasText: 'Готовые объекты' }).first();
  await templates.getByLabel('Объект').selectOption({ label: 'Баскетбольный зал 28 × 15' });
  await templates.getByRole('button', { name: 'Создать объект' }).click();
  const confirm = page.locator('.ask button', { hasText: 'Продолжить' });
  if (await confirm.count()) await confirm.click();
  await expect(page.getByRole('heading', { name: /^Светильники \(/ })).toBeVisible();
  await page.getByRole('button', { name: 'План', exact: true }).first().click();
  await expect(page.locator('.paper')).toBeVisible();

  const card = planeCard(page);
  await expect(card.locator('button.plane-row')).toHaveCount(1);
  const before = await digest(page);

  // Drag a rectangle on the plan: it becomes the second plane and is selected at once. Shift makes
  // the step 0,1 m, so the corner of the new plane sits under the pointer and can be grabbed next.
  await card.getByRole('button', { name: /Нарисовать плоскость/ }).click();
  await expect(page.locator('.hint', { hasText: 'Потяните мышью' })).toBeVisible();
  const canvas = page.locator('.plan canvas').first();
  const box = (await canvas.boundingBox())!;
  const from = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.45 };
  const to = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 };
  await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');

  // The window «Новая плоскость» opens with the drawn size already in the fields: name, height
  // and the game are written down here, as DIALux asks for a face.
  const window = page.getByRole('dialog', { name: 'Новая плоскость' });
  await expect(window).toBeVisible();
  await expect(window.getByLabel('длина, м')).not.toHaveValue('');
  await expect(window.getByLabel('ширина, м')).not.toHaveValue('');
  await expect(window.getByLabel('высота, м')).toHaveValue('0');
  await window.getByRole('button', { name: /Создать плоскость/ }).click();
  await expect(window).toBeHidden();

  await expect(card.locator('button.plane-row')).toHaveCount(2);
  await expect(card.locator('button.plane-row').nth(1)).toContainText('Плоскость 1');
  // The drawn plane is the one the numbers are about: its own size, its own average.
  await expect(card.locator('button.plane-row').nth(1)).toContainText('лк');
  await expect.poll(() => digest(page)).not.toBe(before);

  const num = async (label: string) => Number((await card.getByLabel(label).inputValue()).replace(',', '.'));

  // A size from the list of sports: the court of volleyball is 18 × 9, the place and turn stay.
  await card.getByLabel('Типовой размер площадки').selectOption({ label: 'Волейбол, 18 × 9, м' });
  await expect.poll(() => num('длина, м')).toBe(18);
  expect(await num('ширина, м')).toBe(9);
  // The size comes with the underlay of the game: the plane is drawn as a volleyball court.
  await expect(card.getByLabel('Разметка плоскости')).toHaveValue('volleyball');
  const volleyball = await digest(page);
  // Another game on the same plane: the lines on the plan are other lines.
  await card.getByLabel('Разметка плоскости').selectOption({ label: 'Баскетбол 28 × 15' });
  await expect.poll(() => digest(page)).not.toBe(volleyball);
  await card.getByLabel('Разметка плоскости').selectOption({ label: 'Волейбол 18 × 9' });
  await expect.poll(() => digest(page)).toBe(volleyball);

  // The diamond in the middle is the handle that moves the plane: the size stays as it was.
  const at = await calibrate(page);
  const wasX = await num('X центра, м');
  const home = at(wasX, await num('Y центра, м'));
  const keptWidth = await num('длина, м');
  await page.mouse.move(home.x, home.y);
  await page.mouse.down();
  await page.mouse.move(home.x + 50, home.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => num('X центра, м')).not.toBe(wasX);
  const movedTo = await num('X центра, м');
  expect(await num('длина, м')).toBe(keptWidth);
  const movedCentre = { x: movedTo, y: await num('Y центра, м') };

  // Arrow keys move the plane by half a metre, and one undo takes that step back.
  await page.locator('.plan').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => num('X центра, м')).toBeCloseTo(movedCentre.x + 0.5, 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => num('X центра, м')).toBeCloseTo(movedCentre.x, 1);

  // The corner of the selected plane is a handle: drag it and the size follows the mouse. The
  // sheet may have been re-centred by the panel, so the canvas is measured again before the grab.
  const frame = await calibrate(page);
  const x0 = await num('X центра, м');
  const y0 = await num('Y центра, м');
  const width = await num('длина, м');
  const height = await num('ширина, м');
  // The bottom right corner of an unturned plane, in world metres and then on the sheet.
  const corner = frame(x0 + width / 2, y0 - height / 2);
  const wasHeight = height;
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x, corner.y + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => num('ширина, м')).toBeGreaterThan(wasHeight);

  // The size is a number, not only a mouse gesture: type a length of 10 m.
  const length = card.getByLabel('длина, м');
  await expect(length).toBeVisible();
  await length.fill('10');
  await length.press('Enter');
  await expect(card.locator('button.plane-row').nth(1)).toContainText('10 ×');
  const resized = await digest(page);
  await expect.poll(() => digest(page)).not.toBe(before);

  // A turn makes the rectangle another drawing as well.
  const turn = card.getByLabel('поворот, °');
  await turn.fill('30');
  await turn.press('Enter');
  await expect.poll(async () => (await digest(page)) !== resized).toBe(true);

  // A copy beside it, then the copy is removed and one plane stays.
  await card.getByRole('button', { name: /Дублировать/ }).click();
  await expect(card.locator('button.plane-row')).toHaveCount(3);
  await card.getByRole('button', { name: /Удалить/ }).click();
  await expect(card.locator('button.plane-row')).toHaveCount(2);

  // Ctrl+Z brings the copy back, as every other edit in the editor.
  await page.keyboard.press('Control+z');
  await expect(card.locator('button.plane-row')).toHaveCount(3);

  expect([...new Set(errors)]).toEqual([]);
});
