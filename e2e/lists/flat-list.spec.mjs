// Owner request, 30 December 2026 (direction 4 of the UI review): List and Tree rows sit on the page
// under a heading with a line, fields have no box, toolbar buttons say their names on desktop, and
// each chosen tab or switch has the same pale fill.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HF" });
  const card = await store.createTask(project.id, { title: "Confirm the acts", status: "in-progress", priority: "high", assignee: "Ines Okafor", due: "2026-12-31" });
  await store.createTask(project.id, { title: "Write the flow plan", status: "in-progress", priority: "low", due: "2026-12-30" });
  await store.createTask(project.id, { title: "Site walk", status: "todo", parent: card.id });
  return { project, card };
});
const NONE = "rgba(0, 0, 0, 0)";
const open = async (page, view) => {
  await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
  await page.locator(`.task-row[data-card="${app.card.id}"]`).waitFor();
};
// What a CSS colour computes to on this page.
const colour = (page, value) => page.evaluate((value) => {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.backgroundColor = value;
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return computed;
}, value);

onDevices(["desktop", "phone"], () => {
  for (const view of ["list", "tree"]) test(`${view}: rows sit on the page, with a line between them @gate`, async ({ page }) => {
    await open(page, view);
    const rows = await page.locator(".task-row:visible").evaluateAll((rows) => rows.map((row) => {
      const cs = getComputedStyle(row);
      return { fill: cs.backgroundColor, side: cs.borderLeftWidth, top: cs.borderTopWidth, radius: cs.borderTopLeftRadius, first: row.matches(":first-child") };
    }));
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) expect(row).toEqual({ fill: NONE, side: "0px", top: row.first ? "0px" : "1px", radius: "0px", first: row.first });
  });

  test("a status group is a heading with a line in the status's colour @gate", async ({ page }) => {
    await open(page, "list");
    const heading = page.locator('[data-task-drop-value="in-progress"] > .section-title');
    const status = await heading.evaluate((el) => getComputedStyle(el).getPropertyValue("--task-field-color"));
    expect(status).not.toBe("");
    await expect(heading).toHaveCSS("border-bottom-width", "2px");
    await expect(heading).toHaveCSS("border-bottom-color", await colour(page, `color-mix(in srgb, ${status} 38%, var(--paper))`));
    await expect(heading.locator(".count")).toHaveCSS("background-color", NONE);
  });

  test("fields have no box and no dividers, and a status has a dot in its colour @gate", async ({ page, device }) => {
    await open(page, device === "phone" ? "tree" : "list"); // a phone's List says the status in the heading of the group
    const box = page.locator(`.task-row[data-card="${app.card.id}"] ${device === "phone" ? ".phone-task-fields" : ".row-fields"}`);
    const drawn = await box.evaluate((el) => [getComputedStyle(el), getComputedStyle(el, "::before"), getComputedStyle(el, "::after")].map((cs) => cs.content === "none" ? "none" : `${cs.borderTopWidth} ${cs.backgroundColor}`));
    expect(drawn).toEqual([`0px ${NONE}`, "none", "none"]);
    for (const field of await box.locator(":scope > *").all()) expect(await field.evaluate((el) => getComputedStyle(el, "::before").content), "no divider").toBe("none");
    const chip = box.locator(".field-chip-status");
    const dot = await chip.evaluate((el) => { const cs = getComputedStyle(el, "::before"); return { width: cs.width, height: cs.height, fill: cs.backgroundColor }; });
    expect(dot).toEqual({ width: "8px", height: "8px", fill: await colour(page, await chip.evaluate((el) => getComputedStyle(el).getPropertyValue("--task-field-color"))) });
    expect(await chip.evaluate((el) => el.scrollWidth <= el.clientWidth), "In progress shows whole").toBe(true);
  });
});

test("Filters, Sort and IDs say their names on a wide screen, and show icons on a narrow one", async ({ page }) => {
  await open(page, "list");
  const buttons = { Filters: page.locator('[data-board-menu="filters"] > summary'), Sort: page.locator("#sort-button"), IDs: page.locator("[data-card-ids]") };
  for (const [name, button] of Object.entries(buttons)) {
    await expect(button, name).toHaveText(name);
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth), `${name} fits inside its button`).toBe(true);
    await expect(button, `${name} has no border`).toHaveCSS("border-top-color", NONE);
  }
  await page.setViewportSize({ width: 900, height: 800 });
  for (const button of Object.values(buttons)) await expect(button.locator(".tool-label")).toBeHidden();
});

test("the open tab and the IDs switch have the same pale fill and accent text @gate", async ({ page }) => {
  await open(page, "list");
  await page.mouse.move(0, 400);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => window.PencilsAppearance.write({ look: "monokai", theme }), theme);
    const [fill, text] = [await colour(page, "var(--selected)"), await colour(page, "var(--green)")];
    for (const chosen of [page.locator(".topbar .tab.active"), page.locator("[data-card-ids]")]) {
      await expect(chosen).toHaveCSS("background-color", fill);
      await expect(chosen).toHaveCSS("color", text);
    }
  }
});
