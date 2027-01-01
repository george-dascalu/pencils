// Owner report, 29 October 2026: on the Settings page, scrolling the list of sections also
// scrolled the page beside it, and the other way round. The rail and the page now scroll on
// their own; narrow screens stack them in one scroller as before.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSettingsPage, settingsSaved } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Scroll", key: "SC" }) }));
const rail = (page) => page.locator(".settings-navigation");
const pane = (page) => page.locator(".settings-content");
const top = (locator) => locator.evaluate((el) => Math.round(el.getBoundingClientRect().top));
const wheel = async (page, locator, dy) => {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 200));
  await page.mouse.wheel(0, dy);
};

onDevices(["ipad", "desktop"], () => {
  test("the section rail and the page scroll separately", async ({ page, device }) => {
    // A short window, so both the rail and the Organisation page are taller than it.
    await page.setViewportSize({ width: page.viewportSize().width, height: 560 });
    await page.goto(`${app.base}/#project/${app.project.id}/settings/organisation`);
    await expect(page.locator("#settings-page-title")).toHaveText("Details & people");
    for (const el of [rail(page), pane(page)])
      expect(await el.evaluate((e) => e.scrollHeight > e.clientHeight), `${device}: scrollable`).toBe(true);
    const [railTop, paneTop] = [await top(rail(page).locator("h1")), await top(page.locator("#settings-page-title"))];
    await wheel(page, rail(page), 400);
    await expect.poll(() => rail(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await top(page.locator("#settings-page-title")), "the page stays put").toBe(paneTop);
    await wheel(page, pane(page), 400);
    await expect.poll(() => pane(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await rail(page).evaluate((el) => el.scrollTop) > 0 && await top(rail(page).locator("h1")) < railTop, "the rail keeps its own position").toBe(true);
    expect(await page.evaluate(() => document.scrollingElement.scrollTop), "the window itself doesn't scroll").toBe(0);
    // Saving rebuilds the page without moving it.
    const scrolled = await pane(page).evaluate((el) => el.scrollTop);
    // Edit without scrolling the field into view.
    await page.locator('#organisation-form [name="body"]').evaluate((el) => {
      el.value = "Saved while scrolled";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settingsSaved(page);
    await expect(page.locator('#organisation-form [name="body"]')).toHaveValue("Saved while scrolled");
    await expect.poll(() => pane(page).evaluate((el) => el.scrollTop), "the page keeps its scroll").toBe(scrolled);
    // Picking another section rebuilds the rail but keeps it where it was; the new page starts at the top.
    const link = rail(page).locator("nav a", { hasText: "Automation" });
    await link.scrollIntoViewIfNeeded();
    const before = await rail(page).evaluate((el) => el.scrollTop);
    await link.click();
    await expect(page.locator("#settings-page-title")).toHaveText("Automation");
    expect(await rail(page).evaluate((el) => el.scrollTop)).toBe(before);
    expect(await pane(page).evaluate((el) => el.scrollTop)).toBe(0);
    // A choice made before the rail's scroll is reported (scroll events wait for the next frame,
    // longer on a busy device) keeps the rail where it was too. The rail is found inside the same
    // step, as a late redraw (the save's change event) can replace it.
    const [chosen, name] = await page.evaluate(async () => {
      const rail = () => document.querySelector(".settings-navigation");
      rail().scrollTop = 0;
      // Scroll events are sent before the next frame's callbacks: the rail has reported the top.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const el = rail();
      el.scrollTop = el.scrollHeight;
      const top = el.scrollTop, box = el.getBoundingClientRect();
      // A link below the middle of the view, which the rebuilt rail needn't scroll to show.
      const link = [...el.querySelectorAll("nav a:not([aria-current])")].find((a) => a.getBoundingClientRect().top > box.top + el.clientHeight / 2);
      link.click();
      return [top, link.textContent];
    });
    await expect(page.locator("#settings-page-title")).toHaveText(name);
    expect(await rail(page).evaluate((el) => el.scrollTop)).toBe(chosen);
  });

  test("without a project, the organisation settings scroll the same way", async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize().width, height: 560 });
    await page.goto(`${app.base}/#home`);
    await openSettingsPage(page);
    await rail(page).locator("nav a", { hasText: "Details & people" }).click();
    await expect(page.locator("#settings-page-title")).toHaveText("Details & people");
    const railTop = await top(rail(page).locator("h1"));
    await wheel(page, pane(page), 400);
    await expect.poll(() => pane(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await top(rail(page).locator("h1"))).toBe(railTop);
  });
});

onDevices(["phone"], () => test("a phone shows a section alone and scrolls it as one page", async ({ page }) => {
  for (const start of [`#project/${app.project.id}/settings/personal`, "#home"]) {
    await page.goto(`${app.base}/${start}`);
    if (start === "#home") {
      await page.locator(".mobile-menu").click();
      await page.locator(".sidebar .phone-drawer-utilities button", { hasText: "Settings" }).click();
      await page.locator(".settings-navigation nav a", { hasText: "Appearance" }).click();
    }
    await page.locator("#settings-page-title").waitFor();
    expect(await pane(page).evaluate((el) => getComputedStyle(el).overflowY), start).toBe("visible");
    const scroller = page.locator("#view-content");
    await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect.poll(() => top(page.locator(".settings-description")), `${start}: the page scrolls`).toBeLessThan(0);
    // The title, with what happened to the last change, stays (F0.24-15).
    await expect(page.locator("#settings-page-title")).toBeInViewport();
  }
}));

// Since 0.20.24 the sidebar opens over the page, so it no longer narrows Settings: a tablet-width
// window keeps the sections beside the page.
onDevices(["narrow"], () => test("at tablet width the sections stay beside the page", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/organisation`);
  await expect(page.locator("#settings-page-title")).toHaveText("Details & people");
  await expect(page.locator(".settings-navigation nav")).toBeVisible();
}));

onDevices(["desktop", "phone"], () => test("a change from elsewhere leaves a section that loads late where it was scrolled", async ({ page, device }) => {
  const project = await app.store.createProject({ title: `Late ${device}`, key: device === "phone" ? "LP" : "LD" });
  for (let i = 0; i < 30; i++) {
    const card = await app.store.createTask(project.id, { title: `Card ${i}` });
    await app.store.mutate(() => app.store.deleteTask(project.id, card.id, card.revision));
  }
  await page.goto(`${app.base}/#project/${project.id}/settings/trash`);
  await expect(page.locator(".settings-record-list li", { hasText: "Card 29" })).toBeVisible();
  const scroller = page.locator(device === "phone" ? "#view-content" : ".settings-content");
  await scroller.evaluate((el) => { el.scrollTop = 600; });
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(600);
  // The answer waits until the browser has drawn the short "Loading…" page, and has told its new scroll position.
  await page.route("**/api/projects/*/trash", async (route) => {
    await expect(page.locator(".settings-loading")).toBeAttached();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await route.continue();
  });
  const card = await app.store.createTask(project.id, { title: "From elsewhere" });
  await app.store.mutate(() => app.store.deleteTask(project.id, card.id, card.revision));
  await expect(page.locator(".settings-record-list li", { hasText: "From elsewhere" })).toBeAttached();
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(600);
}));
