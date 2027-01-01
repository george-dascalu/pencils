// Owner request: each Week board cell creates a card inline, inheriting its day and group.
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';
import { goToDay } from '../helpers/agenda-range.mjs';

test.use({ allowErrors: [/503/] });
const day = '2026-11-05';
const app = useApp(async store => {
  const project = await store.createProject({ title: 'Inline week', key: 'IW', schema: { tags: [{ name: 'Home' }] } });
  await store.createTask(project.id, { title: 'Assigned card', assignee: 'Ann', due: day });
  return { project };
});
async function open(page, group = 'daypart') {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('board');
  await (await reveal(page.locator('#week-board-rows'))).selectOption(group);
  if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click();
  await page.getByRole('button', { name: 'Hide Unscheduled', exact: true }).click();
}
const cell = (page, value) => page.locator(`.week-board-cell[data-calendar-date="${day}"][data-week-board-value="${value}"]`);
const saved = async title => (await app.store.snapshot(app.project.id)).tasks.filter(t => t.title === title);

onDevices(['desktop', 'ipad', 'phone'], () => {
  test('each cell has a plus that creates inline with its date and time of day', { tag: '@gate' }, async ({ page, device }) => {
    await open(page);
    await expect(page.locator('[data-week-board-add]')).toHaveCount(await page.locator('.week-board-cell').count());
    const target = cell(page, 'afternoon'), plus = target.getByRole('button', { name: /Add card/ });
    await plus.click();
    const form = target.locator('form'), input = form.getByRole('textbox', { name: 'Card title', exact: true });
    await expect(form).toBeVisible();
    await expect(form).toHaveCSS('display', 'flex');
    await expect(form).toHaveCSS('border-top-style', 'solid');
    await expect(page.locator('.task-dialog')).toHaveCount(0);
    if (device === 'desktop') await expect(input).toBeFocused();
    else await expect(input).not.toBeFocused();
    const title = `Inline ${device}`;
    await input.fill(title);
    // The title and buttons fit even in a narrow day column, at shared control height.
    expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    for (const button of await form.locator('button').all()) {
      expect(await button.evaluate(el => el.getBoundingClientRect().height >= parseFloat(getComputedStyle(el).getPropertyValue('--control-height')))).toBe(true);
    }
    if (device === 'desktop') await input.press('Enter');
    else await form.getByRole('button', { name: 'Create card', exact: true }).click();
    await expect(target.locator('.week-board-title', { hasText: title })).toBeVisible();
    await expect(form).toHaveCount(0);
    const [record] = await saved(title);
    expect(record).toMatchObject({ start: day, due: day, start_time: '13:00', due_time: '14:00' });
    await page.reload();
    await expect(target.locator('.week-board-title', { hasText: title })).toBeVisible();
  });
});

// test/calendar-create-model.test.js checks the other row fields.
for (const [group, value, fields] of [['status', 'done', { status: 'done' }], ['none', '', {}]]) test(`inline creation inherits the ${group} row`, async ({ page }) => {
  await open(page, group);
  const target = cell(page, value), title = `Row ${group}`;
  await target.getByRole('button', { name: /Add card/ }).click();
  await target.getByRole('textbox', { name: 'Card title' }).fill(title);
  await target.getByRole('button', { name: 'Create card', exact: true }).click();
  await expect(target.locator('.week-board-title', { hasText: title })).toBeVisible();
  expect(await saved(title)).toHaveLength(1);
  expect((await saved(title))[0]).toMatchObject({ due: day, ...fields });
});

test('Escape cancels an inline draft without creating a card', async ({ page }) => {
  await open(page);
  const target = cell(page, 'morning');
  await target.getByRole('button', { name: /Add card/ }).click();
  const input = target.getByRole('textbox', { name: 'Card title' });
  await input.fill('Cancelled draft');
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(target.getByRole('button', { name: /Add card/ })).toBeFocused();
  expect(await saved('Cancelled draft')).toHaveLength(0);
});

test('a failed inline save keeps its title and retries without duplicating a created card', async ({ page }) => {
  await open(page);
  let calls = 0;
  await page.route('**/tasks', async route => {
    if (route.request().method() !== 'POST' || calls++) return route.continue();
    // The server accepted the card, but the response was lost. Retrying must be idempotent.
    await route.fetch();
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Try again' }) });
  });
  const target = cell(page, 'morning');
  await target.getByRole('button', { name: /Add card/ }).click();
  await target.getByRole('textbox', { name: 'Card title' }).fill('Retry inline');
  await target.getByRole('button', { name: 'Create card', exact: true }).click();
  await expect(target.getByRole('alert')).toContainText('Try again');
  await expect(target.getByRole('textbox', { name: 'Card title' })).toHaveValue('Retry inline');
  await target.getByRole('button', { name: 'Create card', exact: true }).click();
  await expect(target.locator('form')).toHaveCount(0);
  expect(await saved('Retry inline')).toHaveLength(1);
});

onDevices(['ipad', 'phone'], () => {
  test('tapping a cell plus opens the editor and a tap on Create saves', async ({ page, device }) => {
    await open(page);
    const target = cell(page, 'afternoon');
    await target.getByRole('button', { name: /Add card/ }).tap();
    const form = target.locator('form'), input = form.getByRole('textbox', { name: 'Card title', exact: true });
    await expect(form).toBeVisible();
    // Proving the editor doesn't close by itself once the board settles: nothing observable changes.
    await page.waitForTimeout(1500);
    await expect(form).toBeVisible();
    await input.tap();
    await expect(input).toBeFocused();
    const title = `Tapped ${device}`;
    await input.fill(title);
    await form.getByRole('button', { name: 'Create card', exact: true }).tap();
    await expect(target.locator('.week-board-title', { hasText: title })).toBeVisible();
    expect((await saved(title)).length).toBe(1);
    await target.getByRole('button', { name: /Add card/ }).tap();
    await expect(form).toBeVisible();
    await form.getByRole('button', { name: 'Cancel new card', exact: true }).tap();
    await expect(form).toHaveCount(0);
  });
});

onDevices(['ipad', 'phone'], () => {
  test('opening the editor keeps a scrolled Week board where it was', async ({ page }) => {
    await open(page);
    const target = page.locator('.week-board-cell[data-calendar-date="2026-11-05"][data-week-board-value="evening"]');
    // The last row comes above the bottom bar: a tap on a plus behind the bar makes Playwright scroll the board itself.
    await page.locator('.week-board-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.locator('.week-board-day-head[data-calendar-date="2026-11-04"]').evaluate(el => el.scrollIntoView({ inline: 'start', block: 'nearest' }));
    await expect(page.locator('.planning-period h2')).toHaveText('4 Nov – 10 Nov 2026');
    // Scroll snap settles with no event to wait on.
    await page.waitForTimeout(500);
    const place = () => page.locator('.week-board-day-head[data-calendar-date="2026-11-04"]').evaluate(el => Math.round(el.getBoundingClientRect().left));
    const before = await place();
    await target.getByRole('button', { name: /Add card/ }).tap();
    const form = target.locator('form');
    await expect(form).toBeVisible();
    // Proving the redraw doesn't move the board afterwards: nothing observable changes.
    await page.waitForTimeout(500);
    expect(await place()).toBe(before);
    await expect(form).toBeInViewport();
    const field = form.getByRole('textbox', { name: 'Card title', exact: true });
    await field.fill('Scrolled create');
    await field.press('Enter');
    await expect(target.locator('.week-board-title', { hasText: 'Scrolled create' })).toBeVisible();
    // A new card changes its row's height, so only the sideways position is exact.
    await expect.poll(place).toBe(before);
  });
});

// Review finding (F0.22-100): a week, layout or project that was never scrolled starts at its left
// edge, and a later redraw of it mustn't bring back the last week's position. Since F0.24-83 the days go on, so the next
// period starts at the day after the last one in view.
onDevices(['ipad', 'phone'], () => {
  test('another week starts at its left edge and stays there across redraws', async ({ page, device }) => {
    await open(page);
    // The day right of the row names.
    const first = () => page.locator('.week-board-scroll').evaluate(el => {
      const edge = el.querySelector('.week-board-corner').getBoundingClientRect().right;
      return [...el.querySelectorAll('.week-board-day-head')].find(day => Math.abs(day.getBoundingClientRect().left - edge) < 1.5)?.dataset.calendarDate;
    });
    await expect.poll(first).toBe('2026-11-02');
    await page.locator('.week-board-day-head[data-calendar-date="2026-11-05"]').evaluate(el => el.scrollIntoView({ inline: 'start', block: 'nearest' }));
    await expect(page.locator('.planning-period h2')).toHaveText('5 Nov – 11 Nov 2026');
    // A phone has the date picker of the period, which goes to the week of the day; the arrow goes on from the last day.
    const phone = device === 'phone', day = phone ? '2026-11-09' : '2026-11-12';
    await (phone ? goToDay(page, day) : page.locator('[data-feature="month-next"]').click());
    await expect.poll(first).toBe(day);
    // Opening a cell's editor redraws the board.
    const target = page.locator(`.week-board-cell[data-calendar-date="${day}"][data-week-board-value="morning"]`);
    await target.getByRole('button', { name: /Add card/ }).tap();
    await expect(target.locator('form')).toBeVisible();
    await expect.poll(first, 'no position from the last week').toBe(day);
  });
});
