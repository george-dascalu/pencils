// Owner request F0.23-54: Days replaces Show weekends. Week and Week board show 1 day, 3 days (from
// today, or the day chosen), 5 days (Monday to Friday) or 7 days, the arrows moving by as many days
// (a week for 5 and 7); Month and Agenda offer 5 or 7. The choice is kept.
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const app = useApp(async store => ({ project: await store.createProject({ title: 'Calendar days' }) }));
const closeOptions = async page => { if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click(); };
async function open(page, layout) {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption(layout);
  await closeOptions(page);
}
async function days(page, count) {
  await (await reveal(page.locator('#calendar-days'))).selectOption(String(count));
  await closeOptions(page);
}
const shown = (page, selector) => page.locator(selector).evaluateAll(els => els.map(el => el.dataset.calendarDate));
const step = async (page, direction) => { await (await reveal(page.getByRole('button', { name: `${direction} period`, exact: true }))).click(); await closeOptions(page); };

onDevices(['desktop', 'phone'], () => test('Week shows 1, 3, 5 or 7 days, from today for 1 and 3, and the arrows move by as many', async ({ page }) => {
  await open(page, 'week');
  const hours = '.calendar-hours-day:not([inert])'; // the days in view: Week holds more, to scroll to
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']);
  await expect(page.locator('#calendar-days-button')).toHaveAttribute('aria-label', 'Days: 7 days');
  await days(page, 3);
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
  await expect(page.locator('.calendar-all-day .calendar-day:not([inert])')).toHaveCount(3);
  await step(page, 'Next');
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-07', '2026-11-08', '2026-11-09']);
  await days(page, 1);
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-07']);
  await step(page, 'Previous');
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-06']);
  await days(page, 5);
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
  await page.reload();
  await expect.poll(() => shown(page, hours)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
}));

test('Week board shows the chosen days, and Month offers 5 or 7', async ({ page }) => {
  await open(page, 'board');
  await days(page, 3);
  await expect.poll(() => shown(page, '.week-board-day-head')).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('month');
  await page.locator('#calendar-days-button').click();
  const menu = page.getByRole('listbox', { name: 'Days', exact: true });
  await expect(menu.getByRole('option')).toHaveText(['5 days (Mon–Fri)', '7 days']);
  await menu.getByRole('option', { name: '5 days (Mon–Fri)', exact: true }).click();
  await expect(page.locator('.calendar-weekdays > strong')).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
});
