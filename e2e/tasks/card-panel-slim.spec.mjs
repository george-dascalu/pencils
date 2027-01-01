// Owner requests F0.23-56 and F0.23-57: narrowing the card panel keeps its header's actions beside
// Close rather than jumping to the left, and the dates have no calendar button of their own (a click
// on either date opens the calendar) but have the Timed/All day toggle, wide or slim. F0.23-62:
// at every width the card shows its whole ID and its sections (Board, Versions, Comments) as one
// group of icon buttons, never a Card section dropdown.
import { test, expect, onDevices, useApp } from '../fixtures.mjs';
import { expectFieldRows, openDates } from '../helpers/card-fields.mjs';

const app = useApp(async store => {
  // The longest key a project can have (12 letters).
  const project = await store.createProject({ title: 'Slim panel', key: 'CURLYTOPSPRO' });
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

  test('the dates open in the window, with the Timed/All day toggle and no calendar button, wide or slim', async ({ page }) => {
    await open(page);
    const form = page.locator('#task-form'), toggle = form.getByRole('button', { name: 'All day', exact: true });
    for (const width of [900, 400]) {
      await narrow(page, width);
      const panel = await openDates(page), p = await box(panel), value = await box(form.locator('[data-task-dates-open]'));
      await expect(form.getByRole('button', { name: 'Choose start and due dates', exact: true })).toBeHidden();
      await expect(toggle).toBeVisible();
      expect(p.x + p.width, `inside the window at ${width}px`).toBeLessThanOrEqual(1400);
      expect(Math.abs(p.y - value.y - value.height), `beside their value at ${width}px`).toBeLessThanOrEqual(8);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
    // A click on a date opens the calendar for the range.
    await (await openDates(page)).locator('[name="start"]').click();
    await expect(page.locator('#shared-date-picker [data-date-phase="start"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('each field keeps its row, wide or slim', async ({ page }) => {
    await open(page);
    for (const width of [900, 520, 400]) {
      await narrow(page, width);
      await expectFieldRows(page, ['Assignee', 'Status', 'Priority', 'Dates', 'Tags'], `at ${width}px`);
    }
  });
});

// The whole ID, uncut, and the three section buttons with no dropdown.
async function consistent(page, label) {
  const form = page.locator('#task-form'), key = form.locator('.task-editor-header-row .task-key');
  await expect(key, `whole ID ${label}`).toHaveText(app.card.key);
  expect(await key.evaluate(el => el.scrollWidth - el.clientWidth), `ID not cut ${label}`).toBeLessThanOrEqual(0);
  await expect(form.getByRole('combobox', { name: 'Card section', exact: true }), `no dropdown ${label}`).toHaveCount(0);
  for (const pane of ['board', 'history', 'comments']) await expect(form.locator(`.task-pane-switcher [data-feature="task-${pane}"]`), `${pane} button ${label}`).toBeVisible();
}

test.describe('a docked card panel at any width', () => {
  test.use({ viewportSize: { width: 1400, height: 900 } });
  test('keeps the whole card ID and its section buttons', async ({ page }) => {
    await open(page);
    for (const width of [1100, 900, 700, 520, 400]) {
      await narrow(page, width);
      await consistent(page, `in a ${width}px panel`);
    }
    // A narrower window (or a zoomed desktop app) lays the sections over the details instead of beside them.
    for (const width of [900, 700]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('dialog.task-dialog')).toHaveAttribute('data-pane-layout', 'compact');
      await consistent(page, `in a ${width}px window`);
    }
    // In a narrow panel a section replaces the details, and its button pressed again brings them back.
    const form = page.locator('#task-form'), versions = form.locator('.task-pane-switcher [data-feature="task-history"]');
    await versions.click();
    await expect(versions).toHaveAttribute('aria-pressed', 'true');
    await expect(form.locator('.task-history-panel')).toBeVisible();
    await expect(form.locator('.task-editor-content > .dialog-body')).toBeHidden();
    await versions.click();
    await expect(versions).toHaveAttribute('aria-pressed', 'false');
    await expect(form.locator('.task-editor-content > .dialog-body')).toBeVisible();
  });
});

onDevices(['phone'], () => {
  test('a phone card page keeps the whole card ID and its section buttons, in one row', async ({ page }) => {
    await open(page);
    await consistent(page, 'on a phone');
    const row = page.locator('#task-form .task-editor-header-row');
    expect(await row.evaluate(el => el.scrollWidth - el.clientWidth), 'the header row fits').toBeLessThanOrEqual(0);
  });
});
