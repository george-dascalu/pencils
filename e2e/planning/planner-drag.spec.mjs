// The Planner fills the page, and the target at the bottom left cancels the drag of a card without a save.
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const day = '2026-11-05';
const app = useApp(async store => {
  const project = await store.createProject({ title: 'Dock', key: 'DK' });
  // A row each, more than the week shows at once.
  for (const name of ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kay', 'Lou']) await store.createTask(project.id, { title: `${name}'s card`, assignee: name, due: day });
  return { project, plan: await store.createTask(project.id, { title: 'Plan' }), meeting: await store.createTask(project.id, { title: 'Meeting', assignee: 'Ann', due: day }) };
});
const saved = async (id) => (await app.store.snapshot(app.project.id)).tasks.find(t => t.id === id);
test.beforeEach(async () => {
  for (const [t, due] of [[app.plan, null], [app.meeting, day]]) {
    const current = await saved(t.id);
    await app.store.updateTask(app.project.id, t.id, { revision: current.revision, due });
  }
});
const list = (page) => page.locator('.calendar-unscheduled');
const shown = (page, task) => page.locator(`:is(.week-board, .calendar-unscheduled) [data-calendar-card="${task.id}"]`);
async function open(page) {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('board');
  await expect(page.locator('.week-board')).toBeVisible();
  if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click();
}
// On a phone the button is in the row of Search and filter.
async function show(page) { await (await reveal(page.locator('[data-calendar-unscheduled]'))).click(); await expect(list(page)).toBeVisible(); }
// Picks a card up and moves it a little, so the drag has begun.
async function lift(page, grip) {
  await grip.scrollIntoViewIfNeeded();
  const from = await grip.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 - 10, { steps: 3 });
}
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

onDevices(['phone'], () => test('a touch drag can be dropped on Cancel without moving the card', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await open(page);
  await show(page);
  const before = await saved(app.plan.id), card = shown(page, app.plan);
  const r = await card.locator('.agenda-task').boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await expect(card).toHaveClass(/calendar-armed/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 12, y }] });
  const cancel = page.getByRole('button', { name: 'Cancel drag', exact: true });
  await expect(cancel).toBeVisible();
  const target = await cancel.boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: target.x + target.width / 2, y: target.y + target.height / 2 }] });
  await expect(cancel).toHaveClass(/calendar-drop-target/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(cancel).toHaveCount(0);
  await expect(card).toBeVisible();
  expect(await saved(app.plan.id)).toEqual(before);
}));

onDevices(['desktop', 'ipad', 'phone'], () => {
  test('the quarter-circle cancel target keeps a card of the list and a card of a day where they are, without a save', { tag: '@gate' }, async ({ page, device }) => {
    await open(page);
    await show(page);
    let writes = 0;
    page.on('request', r => { if (r.method() === 'PATCH' && r.url().includes('/tasks/')) writes++; });
    for (const task of [app.plan, app.meeting]) {
      const before = await saved(task.id);
      if (task === app.meeting) await list(page).getByRole('button', { name: 'Close Unscheduled', exact: true }).click();
      if (task === app.meeting && device === 'desktop') await page.evaluate(() => document.documentElement.dataset.density = 'compact');
      await lift(page, shown(page, task).locator('[data-action="task-open"]'));
      const cancel = page.getByRole('button', { name: 'Cancel drag', exact: true });
      await expect(cancel).toBeVisible();
      await expect(cancel).toHaveCSS('position', 'fixed');
      const r = await cancel.boundingBox();
      expect(r.x).toBe(0);
      expect(r.width).toBe(r.height);
      const height = await cancel.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--control-height')));
      expect(r.height).toBe(height * 2.5);
      await expect(cancel).toHaveCSS('border-top-right-radius', '100%');
      for (const corner of ['top-left', 'bottom-right', 'bottom-left']) await expect(cancel).toHaveCSS(`border-${corner}-radius`, '0px');
      // Wide screens put it in the real corner; phones keep it above their full-width bottom bar.
      if (device === 'phone') expect(r.y + r.height).toBeCloseTo(await page.evaluate(() => document.querySelector('.topbar .tabs').getBoundingClientRect().top - 8), 0);
      else expect(r.y + r.height).toBe(await page.evaluate(() => innerHeight));
      // Translucent glass: a partly transparent fill with a blur behind it, and the × still readable.
      const glass = await cancel.evaluate(el => { const s = getComputedStyle(el); return { bg: s.backgroundColor, blur: s.backdropFilter || s.webkitBackdropFilter, ink: s.color }; });
      expect(Number(glass.bg.match(/[\d.]+/g)[3] ?? 1)).toBeLessThan(.9);
      expect(glass.blur).toContain('blur');
      expect(await cancel.evaluate(el => {
        const r = el.getBoundingClientRect(), icon = el.querySelector('svg').getBoundingClientRect();
        return icon.left >= r.left && icon.top >= r.top && icon.right <= r.right && icon.bottom <= r.bottom && el.contains(document.elementFromPoint(icon.x + icon.width / 2, icon.y + icon.height / 2));
      })).toBe(true);
      // The cut-away upper-right corner must pass through; the curved area is the drop target.
      expect(await cancel.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width * .9, r.top + r.height * .1)); })).toBe(false);
      expect(await cancel.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width * .6, r.top + r.height * .25)); })).toBe(true);
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 6 });
      await expect(cancel).toHaveClass(/calendar-drop-target/);
      expect(await cancel.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(glass.bg);
      await expect(page.locator('.calendar-drag-preview')).toContainText('Release to cancel');
      await expect(page.locator('.calendar-placement')).toHaveCount(0);
      await page.mouse.up();
      await expect(cancel).toHaveCount(0);
      await expect(page.locator('.calendar-unscheduled[data-drag]')).toHaveCount(0);
      await expect(shown(page, task)).toBeVisible();
      expect(await saved(task.id)).toEqual(before);
    }
    expect(writes).toBe(0);
  });
});

onDevices(['desktop', 'ipad', 'phone'], () => test('the week grid fills its available height without visible scrollbars', { tag: '@gate' }, async ({ page, device }) => {
  await open(page);
  await (await reveal(page.locator('#week-board-rows'))).selectOption('daypart');
  if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click();
  if (device === 'desktop') await page.setViewportSize({ width: 860, height: 1400 });
  const scroll = page.locator('.week-board-scroll');
  for (const listed of [false, true]) {
    if (listed) await show(page);
    await expect(scroll).toHaveCSS('scrollbar-width', 'none');
    await expect.poll(() => page.locator('.week-board').evaluate(el => {
      const r = el.getBoundingClientRect(), viewport = el.parentElement;
      return r.height + 1 >= viewport.clientHeight && el.scrollHeight <= el.clientHeight + 1;
    })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
}));

onDevices(['desktop', 'ipad'], () => {
  test('a week scrolled to its end stays put during a scheduled card drag', async ({ page }) => {
    await open(page);
    const week = page.locator('.week-board-scroll');
    const end = await week.evaluate((el) => { el.scrollTop = el.scrollHeight; return el.scrollTop; });
    expect(end).toBeGreaterThan(0);
    const id = await week.locator('.week-board-title').evaluateAll((els, top) => els.find(el => {
      const r = el.getBoundingClientRect(), view = el.closest('.week-board-scroll').getBoundingClientRect();
      return r.top > view.top + 60 && r.bottom < top - 60;
    })?.closest('[data-calendar-card]').dataset.calendarCard, page.viewportSize().height);
    expect(id).toBeTruthy();
    const title = week.locator(`[data-calendar-card="${id}"] .week-board-title`), at = await title.boundingBox();
    await lift(page, title);
    await frames(page);
    expect(await week.evaluate((el) => el.scrollTop)).toBe(end);
    expect((await title.boundingBox()).y).toBe(at.y);
    await page.keyboard.press('Escape');
    expect(await week.evaluate((el) => el.scrollTop)).toBe(end);
  });
});

// Owner request: every Calendar layout runs under the floating bottom bar, like List and Tree.
onDevices(['ipad', 'phone'], () => {
  for (const [mode, scroller] of [['month', '.calendar-scroll'], ['week', '.calendar-hours-scroll'], ['agenda', '.calendar-agenda'], ['board', '.week-board']]) {
    test(`the ${mode} layout runs to the bottom of the screen under the bar and scrolls clear of it`, { tag: '@gate' }, async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
      await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
      await (await reveal(page.locator('#calendar-mode'))).selectOption(mode);
      if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click();
      const area = page.locator(scroller).first();
      await expect(area).toBeVisible();
      const m = await page.evaluate(sel => {
        const el = document.querySelector(sel), bar = document.querySelector('.topbar .tabs').getBoundingClientRect(), r = el.getBoundingClientRect();
        return { bottom: Math.round(r.bottom), height: innerHeight, pad: parseFloat(getComputedStyle(el).paddingBottom), barTop: bar.top, overscroll: getComputedStyle(el).overscrollBehaviorY };
      }, scroller);
      expect(m.bottom).toBeGreaterThanOrEqual(m.height - 6);
      expect(m.pad).toBeGreaterThanOrEqual(m.height - m.barTop);
    });
  }
});
