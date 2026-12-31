// Owner request, 31 December 2026 (review of the iPhone, iPad and desktop screens): a busy week in Month
// took most of the screen. It shows four rows of cards, and each of its days says how many more it has.
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const day = '2026-11-05', quiet = '2026-11-12', week = '2026-11-02';
const app = useApp(async store => {
  const project = await store.createProject({ title: 'Busy month', key: 'BM' });
  const cards = [];
  for (let i = 0; i < 7; i++) cards.push(await store.createTask(project.id, { title: `Busy ${i + 1}`, order: 1024 * (i + 1), due: day }));
  const run = await store.createTask(project.id, { title: 'Run', order: 1024 * 8, start: '2026-11-04', due: '2026-11-06' });
  for (let i = 0; i < 5; i++) await store.createTask(project.id, { title: `Quiet ${i + 1}`, order: 1024 * (i + 10), due: quiet });
  const other = await store.createTask(project.id, { title: 'Other', order: 1024 * 20, due: '2026-11-10' });
  const late = await store.createTask(project.id, { title: 'Late', order: 1024 * 21, due: '2026-11-09' });
  const long = await store.createTask(project.id, { title: 'Long', order: 1024 * 22, start: '2026-11-17', due: '2026-11-19' });
  return { project, cards, run, other, late, long };
});
const open = async page => {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('month');
  const close = page.getByRole('button', { name: 'Close view options', exact: true });
  if (await close.isVisible()) await close.click();
  await expect(row(page).locator('.calendar-task').first()).toBeVisible();
};
const row = (page, start = week) => page.locator(`.calendar-week[data-week="${start}"]`);
const titles = locator => locator.locator('.calendar-task .calendar-card-title').evaluateAll(els => els.map(el => el.textContent.replace(/^\S+ /, '')));
const more = page => row(page).locator('[data-calendar-more]');

onDevices(['desktop', 'ipad', 'phone'], () => test('a busy week shows four rows, and "+4 more" shows the others', async ({ page, device }) => {
  await open(page);
  expect(await titles(row(page))).toEqual(['Busy 1', 'Busy 2', 'Busy 3', 'Busy 4']);
  await expect(more(page)).toHaveText(['+1 more', '+4 more', '+1 more']); // Run is on three days
  const button = row(page).locator(`[data-calendar-more="${day}"]`), box = await button.boundingBox();
  await expect(button).toHaveAccessibleName(/^Show 4 more cards on .*5/);
  if (device !== 'desktop') expect(box.height).toBeGreaterThanOrEqual(44);
  const cell = await row(page).locator(`.calendar-day[data-calendar-date="${day}"]`).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(cell.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(cell.x + cell.width + 1);
  expect(await row(page, '2026-11-09').locator('.calendar-task').count(), 'a fifth row takes no more space than the button').toBe(7);
  await expect(row(page, '2026-11-09').locator('[data-calendar-more]')).toHaveCount(0);

  const top = (await row(page).boundingBox()).y;
  await button.click();
  expect((await titles(row(page))).length).toBe(8);
  expect(Math.abs((await row(page).boundingBox()).y - top), 'the week stays where it was').toBeLessThanOrEqual(1);
  await expect(more(page)).toHaveText(['Show less']);
  await expect(more(page), 'the keyboard stays on the control').toBeFocused();
  await more(page).click();
  expect((await titles(row(page))).length).toBe(4);
  await expect(button, 'and goes back to the day that opened the week').toBeFocused();
}));

const drop = async (page, card, to) => {
  const from = await page.locator(`.calendar-task[data-calendar-card="${card.id}"]`).first().boundingBox();
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await expect(page.locator('.calendar-task.calendar-placement').first()).toBeVisible();
  await page.mouse.up();
};
const middle = async (page, date, start) => { const box = await row(page, start).locator(`.calendar-day[data-calendar-date="${date}"]`).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height - 6 }; };
test('a card dropped where its row would be hidden opens the week', async ({ page }) => {
  await open(page);
  await drop(page, app.late, await middle(page, quiet, '2026-11-09')); // the sixth card of a day that shows five
  await expect.poll(() => titles(row(page, '2026-11-09'))).toContain('Late');
  await expect(row(page, '2026-11-09').locator('[data-calendar-more]')).toHaveText(['Show less']);
  await row(page, '2026-11-09').locator('[data-calendar-more]').click();
  expect(await titles(row(page, '2026-11-09')), 'the person can close it').not.toContain('Late');
  await drop(page, app.long, await middle(page, '2026-11-03', week)); // no card on its first day, but on its last day
  await expect.poll(() => titles(row(page))).toContain('Long');
});

test('a card dropped on a busy day shows, in the place where it was dropped', async ({ page }) => {
  await open(page);
  const card = page.locator(`.calendar-task[data-calendar-card="${app.other.id}"]`), last = page.locator(`.calendar-task[data-calendar-card="${app.cards[3].id}"]`);
  const from = await card.boundingBox(), to = await last.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 3, { steps: 8 });
  await expect(page.locator('.calendar-drop-line')).toBeVisible();
  const line = await page.locator('.calendar-drop-line').boundingBox();
  expect(Math.abs(line.y - (to.y + to.height)), 'the line is below the last card in view').toBeLessThanOrEqual(6);
  const bar = await page.locator('.calendar-task.calendar-placement').boundingBox();
  expect(bar.y + bar.height, 'the week does not grow for the new place').toBeLessThanOrEqual((await row(page, '2026-11-09').boundingBox()).y + 1);
  await page.mouse.up();
  await expect.poll(async () => (await titles(row(page))).filter((title) => title !== 'Long')).toEqual(['Busy 1', 'Busy 2', 'Busy 3', 'Busy 4', 'Other', 'Busy 5', 'Busy 6', 'Busy 7', 'Run']);
  const saved = (await app.store.snapshot(app.project.id)).tasks.find(t => t.id === app.other.id);
  expect(saved.due).toBe(day);
});
