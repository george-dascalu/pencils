// Owner request (F0.22-74): in the Calendar, today's date stands out in every layout; since F0.24-13 with the
// highlighter's mark in place of an underline.
import { test, expect, useApp } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';

const app = useApp(async store => {
  const project = await store.createProject({ title: 'Today' });
  // Agenda lists only days with cards.
  await store.createTask(project.id, { title: 'Due today', due: '2026-11-04' });
  await store.createTask(project.id, { title: 'Due tomorrow', due: '2026-11-05' });
  return { project };
});
// Each layout's label for a date.
const labels = {
  month: (day) => `.calendar-day[data-calendar-date="${day}"] > button:first-child > .calendar-date`,
  week: (day) => `.calendar-day[data-calendar-date="${day}"] > button:first-child > .calendar-date`,
  board: (day) => `.week-board-day-head[data-calendar-date="${day}"] .week-board-number`,
  agenda: (day) => `.agenda-day[data-calendar-date="${day}"] > h3 > time`,
};
const fill = (page, selector) => page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor);

test("today's date has the highlighter's mark in every Calendar layout, and no other day has @gate", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  const mark = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--hl)';
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  for (const [mode, label] of Object.entries(labels)) {
    await (await reveal(page.locator('#calendar-mode'))).selectOption(mode);
    await expect(page.locator(label('2026-11-04'))).toBeVisible();
    expect(await fill(page, label('2026-11-04')), mode).toBe(mark);
    expect(await fill(page, label('2026-11-05')), mode).toBe('rgba(0, 0, 0, 0)');
  }
});

// The wash wins over the fills of a weekend, of every second month and of dark cells.
for (const [name, today] of [["a weekday", "2026-12-09"], ["a weekday in a shaded month", "2026-11-04"], ["a weekend", "2026-11-07"]])
  test(`today's cell has the wash on ${name}, in light and dark @gate`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${today}T12:00:00`));
    await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
    for (const mode of ["month", "week"]) {
      await (await reveal(page.locator("#calendar-mode"))).selectOption(mode);
      const cell = page.locator(`.calendar-day[data-calendar-date="${today}"]`);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((theme) => window.PencilsAppearance.write({ look: "default", theme }), theme);
        const wash = await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement("i"));
          probe.style.color = "var(--hl-wash)";
          const { color } = getComputedStyle(probe);
          probe.remove();
          return color;
        });
        await expect(cell, `${mode} ${theme}`).toHaveCSS("background-color", wash);
      }
    }
  });
