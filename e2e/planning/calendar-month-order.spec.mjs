// Owner request F0.23-55: in Month, a card dragged up or down within its day (or to a place in another
// day) goes where it was dropped, as in a Week board cell; a line shows the place while dragging.
import { test, expect, useApp } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const day = '2026-11-05';
const app = useApp(async store => {
  const project = await store.createProject({ title: 'Month order', key: 'MO' });
  const cards = [];
  for (const [i, title] of ['Alpha', 'Bravo', 'Charlie'].entries()) cards.push(await store.createTask(project.id, { title, order: 1024 * (i + 1), due: day }));
  return { project, cards };
});
const inDay = page => page.locator('.calendar-task[data-calendar-card]').evaluateAll((els, ids) => els.filter(el => ids.includes(el.dataset.calendarCard)).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(el => el.querySelector('.calendar-card-title').textContent.replace(/^MO-\d+ /, '')), app.cards.map(c => c.id));
const saved = async id => (await app.store.snapshot(app.project.id)).tasks.find(t => t.id === id);

test('a card dragged within its Month day goes where it is dropped', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('month');
  await expect.poll(() => inDay(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
  const card = id => page.locator(`.calendar-task[data-calendar-card="${id}"]`).first();
  const from = await card(app.cards[2].id).boundingBox(), to = await card(app.cards[0].id).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 4, { steps: 8 });
  const line = page.locator('.calendar-drop-line');
  await expect(line).toBeVisible();
  const l = await line.boundingBox();
  expect(Math.abs(l.y + l.height / 2 - to.y), 'the line sits above Alpha').toBeLessThanOrEqual(4);
  await page.mouse.up();
  await expect(line).toHaveCount(0);
  await expect.poll(() => inDay(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
  await expect.poll(async () => (await saved(app.cards[2].id)).order < (await saved(app.cards[0].id)).order).toBe(true);
  expect((await saved(app.cards[2].id)).due, 'its date stays').toBe(day);
  await page.reload();
  await expect.poll(() => inDay(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
  // Dropped back in its own place, a card leaves the order alone: no line and no new rank.
  const rank = (await saved(app.cards[0].id)).order, alpha = await card(app.cards[0].id).boundingBox();
  await page.mouse.move(alpha.x + alpha.width / 2, alpha.y + alpha.height / 2);
  await page.mouse.down();
  await page.mouse.move(alpha.x + alpha.width / 2 + 30, alpha.y + alpha.height / 2 + 3, { steps: 6 });
  await expect(page.locator('.calendar-drag-preview')).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => inDay(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
  expect((await saved(app.cards[0].id)).order).toBe(rank);
});
