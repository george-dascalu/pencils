// Owner request (F0.21-70): a field box with fields turned off covers only the fields it shows.
import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const app = useApp();
let count = 0;
async function seed(off) {
  const project = await app.store.createProject({ title: `Fit ${++count}`, key: `FIT${count}` });
  const { project: p } = await app.store.snapshot(project.id);
  await app.store.updateProject(project.id, { revision: p.revision, schema: { ...p.schema, off } });
  const short = await app.store.createTask(project.id, { title: 'Short', due: '2026-11-04' });
  await app.store.createTask(project.id, { title: 'Longer range', start: '2026-11-04', due: '2026-11-07' });
  return { ...project, card: short.id };
}
// Each visible field's width and the box's, for every row's box.
const measure = locator => locator.evaluateAll(boxes => boxes.map(box => {
  const shown = [...box.children].filter(el => el.getClientRects().length && getComputedStyle(el).position !== 'absolute');
  return { box: box.getBoundingClientRect().width, fields: shown.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0), count: shown.length };
}));

onDevices(['desktop', 'ipad', 'phone'], () => {
  test('field boxes shrink to the fields a project shows, and line up across rows @gate', async ({ page, device }) => {
    await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
    const full = await seed([]), dateOnly = await seed(['assignee', 'status', 'priority']), twoFields = await seed(['assignee', 'priority']);
    const widths = {};
    for (const [name, project] of [['full', full], ['date', dateOnly], ['two', twoFields]]) {
      await page.goto(`${app.base}/#project/${project.id}/calendar`);
      await (await reveal(page.locator('#calendar-mode'))).selectOption('agenda');
      if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click();
      // Every project has two cards: wait for this one's, not the last project's rows.
      await expect(page.locator(`.calendar-agenda [data-calendar-card="${project.card}"]`)).toBeVisible();
      const boxes = page.locator('.calendar-agenda .agenda-fields');
      await expect(boxes).toHaveCount(2);
      const rows = await measure(boxes);
      expect(new Set(rows.map(r => Math.round(r.box))).size, 'boxes line up').toBe(1);
      for (const r of rows) expect(Math.abs(r.box - r.fields), 'the box is as wide as its fields').toBeLessThanOrEqual(4);
      widths[name] = rows[0].box;
    }
    expect(widths.date).toBeLessThan(widths.two);
    expect(widths.two).toBeLessThan(widths.full);
    // List rows follow the same rule, and on phones Tree's: a phone's List has no box (phone-list-line.spec.mjs).
    const list = {};
    for (const [name, project] of [['full', full], ['date', dateOnly], ['two', twoFields]]) {
      await page.goto(`${app.base}/#project/${project.id}/${device === 'phone' ? 'tree' : 'list'}`);
      await expect(page.locator(`#view-content [data-task-order-row="${project.card}"]`)).toBeVisible();
      const boxes = page.locator(device === 'phone' ? '#view-content .phone-task-fields' : '#view-content .task-row > .row-fields');
      await expect(boxes).toHaveCount(2);
      const rows = await measure(boxes);
      expect(new Set(rows.map(r => Math.round(r.box))).size, 'List boxes line up').toBe(1);
      for (const r of rows) expect(Math.abs(r.box - r.fields), 'the List box is as wide as its fields').toBeLessThanOrEqual(4);
      list[name] = rows[0].box;
    }
    expect(list.date).toBeLessThan(list.two);
    expect(list.two).toBeLessThan(list.full);
  });
});

// F0.24-22: with its dot, a status name of the standard workflow stays whole on phones, the smallest included.
onDevices(['phone', 'small'], () => {
  test('no status name or date is cut in List, Tree and Agenda on a phone', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-24T12:00:00'));
    const project = await app.store.createProject({ title: `Names ${++count}`, key: `NAM${count}` });
    const names = ['backlog', 'todo', 'in-progress', 'review', 'done'];
    for (const status of names) await app.store.createTask(project.id, { title: status, status, priority: 'high', ...(status === 'todo' ? {} : { start: '2026-11-23' }), due: '2026-11-28' });
    for (const view of ['list', 'tree', 'calendar']) {
      await page.goto(`${app.base}/#project/${project.id}/${view}`);
      if (view === 'calendar') {
        await (await reveal(page.locator('#calendar-mode'))).selectOption('agenda');
      }
      const chips = page.locator(view === 'calendar' ? '.calendar-agenda .field-chip-status:visible' : '#view-content .phone-task-fields .field-chip-status:visible');
      await expect(chips).toHaveCount(view === 'list' ? 0 : names.length); // List says the status in the headings of its groups
      const dates = page.locator(view === 'calendar' ? '.calendar-agenda .row-due:visible' : '#view-content .phone-task-fields .phone-due:visible');
      await expect(dates).toHaveCount(names.length);
      const cut = (els) => els.flatMap((el) => [el, ...el.querySelectorAll('*')]).filter((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX !== 'visible' && getComputedStyle(el).position !== 'absolute').map((el) => `${el.className} ${el.textContent.trim()}: ${el.scrollWidth} in ${el.clientWidth}`);
      for (const parts of [chips, dates]) expect(await parts.evaluateAll(cut), view).toEqual([]);
    }
  });
});
