// People, appearance and sidebar controls keep a compact, aligned layout on every device.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSidebar } from "../helpers/menu-controls.mjs";
const app = useApp(async store => {
  const organisation = await store.createOrganisation({ title: "Layout", people: [{ id: "george", name: "George", capacity: 40 }], teams: [] });
  const project = await store.createProject({ title: "Layout", organisation: organisation.id });
  return { organisation, project };
});
onDevices(["desktop", "ipad", "phone"], () => {
  test("people fields align and availability expands below them", async ({ page, device }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/settings/organisation`);
    const person = page.locator('[data-person="george"]');
    await expect(person).toBeVisible();
    const fields = person.locator(':scope > label input');
    await expect(fields).toHaveCount(4);
    const before = await fields.evaluateAll(els => els.map(el => el.getBoundingClientRect().top - el.closest(".person-row").getBoundingClientRect().top));
    if (device === "desktop") expect(Math.max(...before) - Math.min(...before)).toBeLessThan(1);
    await person.locator("summary").click();
    expect(await fields.evaluateAll(els => els.map(el => el.getBoundingClientRect().top - el.closest(".person-row").getBoundingClientRect().top))).toEqual(before);
    expect(await person.locator("details").evaluate(el => getComputedStyle(el).gridColumn)).toBe("1 / -1");
    const days = person.locator("[data-person-day]");
    await days.first().uncheck();
    await expect.poll(async () => (await app.store.getOrganisation(app.organisation.id)).people[0].working_days).not.toContain(1);
    await days.first().check();
    await person.locator('[data-person-field="time_off"]').fill("2026-12-24, 2026-12-25");
    const scroll = await page.locator("#view-content").evaluate(el => el.scrollTop);
    await person.locator('[data-person-field="time_off"]').blur();
    await expect.poll(async () => (await app.store.getOrganisation(app.organisation.id)).people[0].time_off).toEqual(["2026-12-24", "2026-12-25"]);
    if (device === "phone") await expect.poll(() => page.locator("#view-content").evaluate(el => el.scrollTop)).toBe(scroll);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
  test("a setting is a row: its name, its help and its control on one line", async ({ page, device }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/settings/personal`);
    const panel = page.locator("#settings-panel"), box = async (locator) => (await locator.boundingBox());
    const row = (name) => panel.locator(".setting-row").filter({ has: page.getByText(name, { exact: true }) }).first();
    await expect(row("Theme")).toBeVisible();
    const column = await box(page.locator(".settings-section-heading"));
    expect(column.width, "one column of text width").toBeLessThanOrEqual(760);
    const starts = [], sections = { personal: ["Theme", "Spacing", "Document text size", "Document font", "Corner roundness"], boards: ["Navigation", "Two-finger tap"], bars: ["Archived projects"] };
    for (const [section, name] of Object.entries(sections).flatMap(([section, names]) => names.map((name) => [section, name]))) {
      await page.evaluate(([id, section]) => { location.hash = `#project/${id}/settings/${section}`; }, [app.project.id, section]);
      await expect(row(name)).toBeVisible();
      const [name1, control, whole] = [await box(row(name).locator(".setting-name")), await box(row(name).locator(".setting-control")), await box(row(name))];
      expect(whole.x + whole.width, `${name}: inside the column`).toBeLessThanOrEqual(column.x + column.width + 1);
      if (device === "phone" && name.match(/size|roundness/)) expect(control.y, `${name}: a slider goes below its name`).toBeGreaterThanOrEqual(name1.y + name1.height);
      else {
        expect(control.x, `${name}: beside its name`).toBeGreaterThanOrEqual(name1.x + name1.width);
        expect(Math.abs(name1.y + name1.height / 2 - control.y - control.height / 2), `${name}: in the middle of the row`).toBeLessThan(1);
      }
      starts.push(Math.round(control.x));
    }
    if (device !== "phone") expect(new Set(starts).size, `controls start on one line: ${starts}`).toBe(1);
    // A slider and a switch take a finger on touch screens.
    const height = await panel.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--control-height")));
    const toggle = panel.getByRole("switch", { name: "Archived projects" });
    expect(await toggle.evaluate((el) => parseFloat(getComputedStyle(el, "::before").height))).toBeGreaterThanOrEqual(height);
    await page.goto(`${app.base}/#project/${app.project.id}/settings/personal`);
    expect((await box(panel.getByRole("slider", { name: "Line height" }))).height).toBeGreaterThanOrEqual(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("a switch that is on looks different in light and in dark @gate", async ({ page }) => {
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`${app.base}/#project/${app.project.id}/settings/bars`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      const toggle = page.getByRole("switch", { name: "Archived projects" });
      const colour = () => toggle.evaluate((el) => getComputedStyle(el).backgroundColor);
      await toggle.uncheck();
      expect(await colour(), `${colorScheme}: off is empty`).toBe("rgba(0, 0, 0, 0)");
      await toggle.check();
      const green = await toggle.evaluate((el) => { el.style.color = "var(--green)"; return getComputedStyle(el).color; });
      expect(await colour(), `${colorScheme}: on is green`).toBe(green);
      await toggle.uncheck();
    }
  });
  test("the title and the save state stay on the screen, and a dangerous action has a red line above it @gate", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/settings/personal`);
    const title = page.locator("#settings-page-title");
    await expect(title).toHaveText("Appearance");
    await page.locator("#settings-panel .setting-group").last().scrollIntoViewIfNeeded();
    await expect(title, "after a scroll to the last group").toBeInViewport();
    await page.goto(`${app.base}/#project/${app.project.id}/settings/advanced`);
    const heading = page.locator(".setting-group.danger > h3");
    await expect(heading).toHaveText("Archive or delete");
    const [line, danger, text] = await heading.evaluate((el) => {
      const probe = Object.assign(document.createElement("i"), { style: "color: var(--danger)" });
      el.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      const style = getComputedStyle(el);
      return [`${style.borderBottomWidth} ${style.borderBottomColor}`, colour, style.color];
    });
    expect(line).toBe(`2px ${danger}`);
    expect(text).toBe(danger);
  });

  test("the sidebar links each own a row", async ({ page }) => {
    await page.goto(`${app.base}/#project/${app.project.id}/settings/personal`);
    await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("paper");
    await expect.poll(() => page.locator("html").getAttribute("data-look")).toBe("paper");
    await openSidebar(page);
    const links = page.locator(".personal-links > .directory-link");
    await expect(links).toHaveCount(3);
    expect(await links.first().evaluate(el => getComputedStyle(el.parentElement).flexDirection)).toBe("column");
    const rects = await links.evaluateAll(els => els.map(el => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, contained: el.scrollWidth <= el.clientWidth };
    }));
    expect(rects.every(r => r.contained)).toBe(true);
    expect(rects[1].top).toBeGreaterThanOrEqual(rects[0].bottom);
    expect(rects[2].top).toBeGreaterThanOrEqual(rects[1].bottom);
  });
});
