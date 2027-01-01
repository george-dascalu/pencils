// Owner request (F0.24-82): one dropdown for how the Calendar looks. The Layout menu has the layouts, then the days
// in view, then the Card IDs switch. Before, Days and Card IDs were buttons of their own in the bar.
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const app = useApp(async store => {
  const project = await store.createProject({ title: 'Layout menu', key: 'LM' });
  await store.createTask(project.id, { title: 'Water the beds', start: '2026-11-04', due: '2026-11-04' });
  return { project };
});
const button = page => page.locator('#calendar-mode-button'), panel = page => page.locator('[data-board-menu="calendar-layout"] > .board-menu-panel');
const row = (page, name) => panel(page).getByRole('button', { name, exact: true });
const chosen = page => panel(page).locator('button[aria-pressed="true"]').allInnerTexts().then(names => names.map(name => name.trim()));
const inView = page => page.locator('.calendar-hours-day:not([inert])').evaluateAll(els => els.map(el => el.dataset.calendarDate));
async function open(page, layout = 'week') {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption(layout);
}
const openMenu = async page => { await reveal(panel(page).locator('[data-calendar-choice]').first()); await expect(panel(page)).toBeVisible(); };

onDevices(['desktop', 'ipad', 'phone'], () => {
  test('the Layout menu has the layouts, the days and the card IDs', { tag: '@gate' }, async ({ page, device }) => {
    await open(page);
    await expect(page.locator('#calendar-days-button')).toHaveCount(0);
    await expect(page.locator('[data-card-ids]')).toHaveCount(1);
    await expect(page.locator('[data-card-ids]')).toBeHidden();
    await openMenu(page);
    // The button has the icon of the layout, in the middle. A phone's row in View options has room for the words.
    const inside = await button(page).evaluate(el => {
      const r = el.getBoundingClientRect(), icon = el.querySelector('.icon').getBoundingClientRect(), last = [...el.children].filter(c => c.getClientRects().length).at(-1).getBoundingClientRect();
      return { icon: icon.x + icon.width / 2 - r.x - r.width / 2, end: r.right - last.right, words: !!el.querySelector('.calendar-layout-value').getClientRects().length };
    });
    if (device === 'phone') { expect(inside.words).toBe(true); expect(inside.end).toBeGreaterThanOrEqual(6); }
    else { expect(inside.words).toBe(false); expect(Math.abs(inside.icon)).toBeLessThan(1); }
    await expect(panel(page).getByRole('button')).toHaveText(['Month', 'Week', 'Planner', 'Agenda', '1 day', '3 days', '5 days (Mon–Fri)', '7 days', 'Card IDs']);
    await expect.poll(() => chosen(page)).toEqual(['Week', '7 days', 'Card IDs']);
    await expect(panel(page).getByRole('separator')).toHaveCount(2);
    // A tick shows each choice, and a finger has its full target.
    const look = await panel(page).getByRole('button').evaluateAll(els => els.map(el => [el.getAttribute('aria-pressed') === 'true', parseFloat(getComputedStyle(el, '::after').width) || 0, el.getBoundingClientRect().height]));
    for (const [on, tick, height] of look) {
      expect(tick).toBe(on ? 16 : 0);
      expect(height).toBeGreaterThanOrEqual(device === 'desktop' ? 28 : 44);
    }
    const box = await panel(page).boundingBox(), { width, height } = page.viewportSize();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + Math.min(box.height, height)).toBeLessThanOrEqual(device === 'phone' ? Infinity : height);

    // The days go with the layout, and a choice closes the menu.
    await row(page, '3 days').click();
    await expect(panel(page)).toBeHidden();
    await expect.poll(() => inView(page)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
    await expect(button(page)).toHaveAccessibleName('Layout: Week, 3 days');
    await expect(button(page)).toBeFocused();

    // Card IDs is a switch: the menu stays open, and the cards behind it change.
    const id = page.locator('.calendar-all-day .calendar-task .card-key');
    await expect(id).toHaveText('LM-1');
    await openMenu(page);
    await row(page, 'Card IDs').click();
    await expect(row(page, 'Card IDs')).toHaveAttribute('aria-pressed', 'false');
    await expect(row(page, 'Card IDs')).toHaveAttribute('title', 'Show card IDs');
    expect(await row(page, 'Card IDs').evaluate(el => getComputedStyle(el, '::after').content)).toBe('none');
    await expect(row(page, 'Card IDs')).toBeFocused();
    await expect(id).toHaveCSS('display', 'none');
    await row(page, 'Card IDs').click();
    await expect(id).not.toHaveCSS('display', 'none');

    // Month has whole weeks: with weekends or without.
    await row(page, 'Month').click();
    await expect(page.locator('.calendar[data-layout="month"]')).toBeVisible();
    await openMenu(page);
    await expect(panel(page).getByRole('button')).toHaveText(['Month', 'Week', 'Planner', 'Agenda', '5 days (Mon–Fri)', '7 days', 'Card IDs']);
    await expect.poll(() => chosen(page)).toEqual(['Month', '7 days', 'Card IDs']);
    await row(page, '5 days (Mon–Fri)').click();
    await expect(page.locator('.calendar-weekdays > strong')).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
});

test('the keyboard opens the Layout menu, goes through all its rows and closes it', async ({ page }) => {
  await open(page);
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'Month')).toBeFocused();
  await page.keyboard.press('End');
  await expect(row(page, 'Card IDs')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(row(page, '7 days')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.week-board')).toBeVisible();
  await expect(button(page)).toHaveAccessibleName('Layout: Planner, 7 days');
  await expect(button(page)).toBeFocused();
});

for (const height of [844, 620]) onDevices(['phone'], () => {
  test(`a tap on Layout in View options brings its choices into view on a screen of ${height}px`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height });
    await open(page, 'board');
    if (!await page.locator('.mobile-view-options[open]').count()) await page.locator('.mobile-view-options > summary').click();
    await expect(panel(page)).toBeHidden();
    await page.locator('.mobile-view-options-panel').evaluate(el => { el.scrollTop = el.scrollHeight; });
    const box = await button(page).boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    // Nothing else scrolls here: the rows that a person sees after the tap.
    const seen = () => page.evaluate(() => [...document.querySelectorAll('[data-board-menu="calendar-layout"] .board-menu-panel > button')].filter(el => { const r = el.getBoundingClientRect(); return r.height && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).length);
    await expect.poll(seen).toBeGreaterThanOrEqual(height > 800 ? 9 : 5);
  });
});
