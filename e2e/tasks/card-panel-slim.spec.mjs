// Owner requests F0.23-56 and F0.23-57: narrowing the card panel keeps its header's actions beside
// Close rather than jumping to the left, and the dates box has no calendar button of its own (a click
// on either date opens the calendar) but ends with the Timed/All day toggle, wide or slim.
import { test, expect, useApp } from '../fixtures.mjs';

const app = useApp(async store => {
  const project = await store.createProject({ title: 'Slim panel' });
  const card = await store.createTask(project.id, { title: 'Haircut', start: '2026-11-20', due: '2026-11-20', start_time: '16:15', due_time: '17:00' });
  return { project, card };
});

async function open(page) {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(`[data-action="task-open"][data-id="${app.card.id}"]:visible`).first().click();
  await expect(page.locator('#task-form [name="start_time"]')).toHaveValue('16:15');
}
async function narrow(page, width) {
  const grip = page.getByRole('separator', { name: 'Resize card panel' });
  await grip.focus();
  for (let i = 0; i < 60 && Number(await grip.getAttribute('aria-valuenow')) > width; i++) await page.keyboard.press('ArrowRight');
}
const box = locator => locator.boundingBox();

test.describe('a docked card panel', () => {
  test.use({ viewportSize: { width: 1400, height: 900 } });

  test('the card header keeps its actions beside Close when the panel is slim', async ({ page }) => {
    await open(page);
    const form = page.locator('#task-form'), close = form.locator('.task-editor-header-row > [data-action="dialog-close"]');
    const last = form.locator('.task-editor-actions > :visible').last();
    for (const width of [900, 400]) {
      await narrow(page, width);
      await expect.poll(async () => Math.round((await box(form)).width)).toBeLessThanOrEqual(width + 40);
      const gap = (await box(close)).x - ((await box(last)).x + (await box(last)).width);
      expect(gap, `actions end beside Close at ${width}px`).toBeLessThanOrEqual(16);
    }
  });

  test('the dates box ends with the Timed/All day toggle and has no calendar button, wide or slim', async ({ page }) => {
    await open(page);
    const form = page.locator('#task-form'), range = form.locator('[data-date-range]'), toggle = form.getByRole('button', { name: 'All day', exact: true });
    for (const width of [900, 400]) {
      await narrow(page, width);
      await expect(form.getByRole('button', { name: 'Choose start and due dates', exact: true })).toBeHidden();
      const r = await box(range), t = await box(toggle), times = [await box(form.locator('[name="start_time"]')), await box(form.locator('[name="due_time"]'))];
      expect(t.x + t.width, `inside the box at ${width}px`).toBeLessThanOrEqual(r.x + r.width + 1);
      expect(t.x, `after the times at ${width}px`).toBeGreaterThanOrEqual(Math.max(...times.map(b => b.x + b.width)) - 1);
      expect(r.x + r.width - (t.x + t.width), `at the box's end at ${width}px`).toBeLessThanOrEqual(6);
    }
    // A click on a date still opens the calendar for the range.
    await form.locator('[name="start"]').click();
    await expect(page.locator('#shared-date-picker [data-date-phase="start"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('on one line under the fields, the dates box fills the row, lined up with the fields and tags', async ({ page }) => {
    // F0.23-58: as wide as the fields above it and the tags below, not as wide as its dates.
    await open(page);
    const form = page.locator('#task-form'), range = form.locator('[data-date-range]');
    await narrow(page, 520);
    await expect(range).toHaveCSS('display', 'flex');
    const r = await box(range), fields = await box(form.locator('.task-metadata-main > .task-fields')), tags = await box(form.locator('.task-tags'));
    expect(r.y, 'under the fields').toBeGreaterThanOrEqual(fields.y + fields.height - 1);
    for (const [name, b] of [['fields', fields], ['tags', tags]]) {
      expect(Math.abs(r.x - b.x), `starts with the ${name}`).toBeLessThanOrEqual(1);
      expect(Math.abs(r.x + r.width - (b.x + b.width)), `ends with the ${name}`).toBeLessThanOrEqual(1);
    }
  });
});
