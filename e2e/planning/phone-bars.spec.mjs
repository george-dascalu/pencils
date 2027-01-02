// Owner request (F0.24-85): fewer bars on a phone. The Calendar has one row: the period, then Today, Group by and
// Layout. The search and the filters wait behind a button, as they do in List in Obsidian, and nothing of the row is
// inside View options ("They're like a subdropdown inside the main dropdown").
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const app = useApp(async store => {
  const project = await store.createProject({ title: 'Phone bars', key: 'PB' });
  for (const [title, day] of [['Water the beds', '2026-11-04'], ['Oil the hinge', '2026-11-04'], ['Paint the gate', '2026-11-05']]) await store.createTask(project.id, { title, start: day, due: day, priority: 'high' });
  await store.createTask(project.id, { title: 'No day yet' });
  return { project };
});
const tools = page => page.getByRole('button', { name: 'Search and filter', exact: true }), search = page => page.locator('#search'), layout = page => page.locator('#calendar-mode-button');
const panel = page => page.locator('[data-board-menu="calendar-layout"] > .board-menu-panel');
const box = async locator => { const r = await locator.boundingBox(); return { ...r, right: r.x + r.width, bottom: r.y + r.height, middle: r.y + r.height / 2 }; };
async function open(page, mode, view = 'calendar') {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  if (mode) await (await reveal(page.locator('#calendar-mode'))).selectOption(mode);
}

onDevices(['phone', 'small'], () => {
  for (const [mode, controls] of Object.entries({
    board: ['.calendar-today', '#week-board-rows-button', '#calendar-mode-button'],
    week: ['.calendar-today', '#calendar-mode-button'],
    month: ['.calendar-today', '#calendar-mode-button'],
    agenda: ['.calendar-today', '[data-feature="month-prev"]', '[data-feature="month-next"]', '#calendar-mode-button'],
  })) test(`${mode} has one row: the period, then its buttons`, async ({ page }) => {
    await open(page, mode);
    await expect(search(page)).toBeHidden();
    await expect(page.locator('.mobile-view-options')).toBeHidden();
    const menu = await box(page.locator('.topbar .mobile-menu')), heading = page.locator(mode === 'agenda' ? '.agenda-range-menu > summary' : '.planning-period > h2'), first = await box(heading);
    expect(first.x - menu.right, 'the period starts after the menu button').toBeLessThanOrEqual(12);
    expect(first.x).toBeGreaterThanOrEqual(menu.right);
    expect(await heading.evaluate(el => getComputedStyle(el).textAlign)).toMatch(/^(start|left)$/);
    let end = first.right;
    for (const selector of [...controls, '[data-view-tools]']) {
      const one = await box(page.locator(selector));
      expect(Math.abs(one.middle - first.middle), `${selector} is in the row`).toBeLessThanOrEqual(2);
      expect(one.x, `${selector} comes after the one before`).toBeGreaterThanOrEqual(end - .5);
      expect(one.width, selector).toBeGreaterThanOrEqual(44);
      expect(one.height, selector).toBeGreaterThanOrEqual(44);
      end = one.right;
    }
    expect(end).toBeLessThanOrEqual(page.viewportSize().width);
    expect(await heading.evaluate(el => el.scrollWidth - el.clientWidth), 'the period is not cut').toBeLessThanOrEqual(1);
    if (mode !== 'agenda') await expect(page.locator('[data-feature="month-prev"], [data-feature="month-next"]').filter({ visible: true }), 'a swipe moves the days').toHaveCount(0);
    expect((await box(page.locator('#view-toolbar'))).height, 'one row').toBeLessThanOrEqual(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });

  test('a tap on Layout opens its choices under the button, and all of them are in view', async ({ page }) => {
    await open(page, 'board');
    await layout(page).tap();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('button')).toHaveCount(9);
    const button = await box(layout(page)), menu = await box(panel(page));
    expect(menu.y).toBeGreaterThanOrEqual(button.bottom);
    expect(menu.y - button.bottom).toBeLessThanOrEqual(12);
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.right).toBeLessThanOrEqual(page.viewportSize().width);
    await panel(page).getByRole('button', { name: 'Week', exact: true }).tap();
    await expect(panel(page)).toBeHidden();
    await expect(layout(page)).toHaveAccessibleName('Layout: Week, 7 days');
  });
});

onDevices(['phone'], () => {
  for (const view of ['calendar', 'capacity']) test(`in ${view}, Search and filter opens its row under the period and closes it`, async ({ page }) => {
    await open(page, view === 'calendar' ? 'board' : null, view);
    await expect(tools(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(search(page)).toBeHidden();
    const period = await box(page.locator('.planning-period > h2')), content = await box(page.locator('#view-content'));
    await tools(page).tap();
    await expect(tools(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(search(page)).toBeVisible();
    await expect(search(page), 'a tap on the button opens no keyboard').not.toBeFocused();
    expect(await box(page.locator('.planning-period > h2')), 'the period keeps its place').toEqual(period);
    expect((await box(search(page))).y).toBeGreaterThanOrEqual(period.bottom);
    expect((await box(page.locator(view === 'calendar' ? '[data-calendar-unscheduled]' : '.mobile-view-options > summary'))).right, 'the row has the full width').toBeGreaterThan(page.viewportSize().width - 24);
    expect((await box(search(page))).x).toBeLessThanOrEqual(16);
    await tools(page).tap();
    await expect(search(page)).toBeHidden();
    await expect.poll(async () => (await box(page.locator('#view-content'))).y).toBe(content.y);
  });

  test('a search or a filter that is on keeps its row in view', async ({ page }) => {
    await open(page, 'board');
    await tools(page).tap();
    await search(page).fill('hinge');
    await expect(page.locator('.week-board-card')).toHaveCount(1);
    await tools(page).click({ trial: true, timeout: 500 }).then(() => { throw new Error('the button has no work here, so it is away'); }, () => {});
    await expect(search(page)).toBeVisible();
    await page.reload();
    await expect(search(page), 'after a reload, too').toBeVisible();
    await search(page).fill('');
    await expect(page.locator('.week-board-card')).toHaveCount(3);
    await expect(tools(page)).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.mobile-view-options > summary').tap();
    await page.locator('#filter-priority').selectOption('low');
    await page.getByRole('button', { name: 'Close view options', exact: true }).tap();
    await expect(page.locator('.active-filters')).toBeVisible();
    await expect(page.locator('.mobile-view-options > summary')).toBeVisible();
  });

  // Review, 1 January 2027: the row went with the last letter of the search, and the focus with it.
  test('the row stays while a person works in it', async ({ page }) => {
    await open(page, 'board');
    await tools(page).tap();
    await search(page).fill('hinge');
    await page.reload(); // open only because the search is on
    await search(page).tap();
    await search(page).press('End');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
    await expect(search(page)).toHaveValue('');
    await expect(page.locator('.week-board-card')).toHaveCount(3);
    await expect(search(page)).toBeFocused();
    await expect(tools(page)).toHaveAttribute('aria-expanded', 'true');
    // Clear filters, in the menu of the same row.
    await page.locator('.mobile-view-options > summary').tap();
    await page.locator('#filter-priority').selectOption('low');
    await page.reload();
    await page.locator('.mobile-view-options > summary').tap();
    await page.locator('.mobile-view-options-panel').getByRole('button', { name: 'Clear filters' }).tap();
    await expect(page.locator('.week-board-card')).toHaveCount(3);
    await expect(page.locator('.mobile-view-options-panel')).toBeVisible();
  });

  test('the / key opens the row and puts the cursor in the search', async ({ page }) => {
    await open(page, 'board');
    await expect(search(page)).toBeHidden();
    await page.keyboard.press('/');
    await expect(search(page)).toBeFocused();
    await expect(tools(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('the Planner has the name and the number of a day on one line', async ({ page }) => {
    await open(page, 'board');
    for (const day of ['2026-11-04', '2026-11-05']) {
      const head = page.locator(`.week-board-day-head[data-calendar-date="${day}"], .week-board-day-head:has(time[datetime="${day}"])`).first();
      const name = await box(head.locator('.week-board-weekday')), number = await box(head.locator('.week-board-number'));
      expect(Math.abs(name.middle - number.middle), day).toBeLessThanOrEqual(4);
      expect(number.x).toBeGreaterThanOrEqual(name.right);
      expect((await box(head)).height).toBeLessThanOrEqual(40);
    }
    await expect(page.locator('.week-board-day-head.today small')).toHaveText('Today');
    const first = await box(page.locator('.week-board-card').filter({ hasText: 'Water the beds' })), bar = await box(page.locator('#view-toolbar'));
    expect(first.y - bar.bottom, 'the first card is close to the row').toBeLessThanOrEqual(56);
  });

  test('the range of Agenda opens from the period', async ({ page }) => {
    await open(page, 'agenda');
    const range = page.locator('.agenda-range-menu');
    await range.locator(':scope > summary').tap();
    await expect(range.locator('.range-panel')).toBeVisible();
    const menu = await box(range.locator('.range-panel'));
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.right).toBeLessThanOrEqual(page.viewportSize().width);
    await range.getByRole('button', { name: 'This month', exact: true }).tap();
    await expect(range.locator(':scope > summary')).toContainText('This month');
    // The days of a range that the arrows chose, whole, also on the narrowest phone.
    await page.locator('[data-feature="month-next"]').tap();
    await range.locator(':scope > summary').tap();
    await range.getByRole('button', { name: 'This week', exact: true }).tap();
    await page.locator('[data-feature="month-next"]').tap();
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(range.locator(':scope > summary')).toContainText('9 Nov – 15 Nov 2026');
      expect(await range.locator(':scope > summary').evaluate(el => { const words = document.createRange(); words.selectNodeContents(el.querySelector('span:last-of-type')); const a = words.getBoundingClientRect(), b = el.getBoundingClientRect(); return a.top >= b.top && a.bottom <= b.bottom && a.right <= b.right; }), `${width}px`).toBe(true);
    }
  });

  test('the zoom of Week is in View options', async ({ page }) => {
    await open(page, 'week');
    await tools(page).tap();
    await page.locator('.mobile-view-options > summary').tap();
    await expect(page.locator('.mobile-view-options-panel .calendar-zoom')).toBeVisible();
    await expect(page.locator('.mobile-view-options-panel :is(#calendar-mode-button, [data-card-ids])')).toHaveCount(0);
  });
});

onDevices(['desktop', 'ipad', 'ipad-portrait'], () => test('a wide screen keeps its search, its arrows and its day names', async ({ page }) => {
  await open(page, 'board');
  await expect(search(page)).toBeVisible();
  await expect(page.locator('[data-view-tools]')).toBeHidden();
  await expect(page.locator('[data-feature="month-next"]')).toBeVisible();
  const head = page.locator('.week-board-day-head.today');
  expect((await box(head.locator('.week-board-number'))).y).toBeGreaterThanOrEqual((await box(head.locator('.week-board-weekday'))).bottom - 1);
}));
