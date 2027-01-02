// F0.24-20: the lists of Settings have one shape. A row has a name, what it is now and its main
// control; its other actions are in the ⋯ menu, and a person or a team opens below its row.
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, expect, onDevices } from "../fixtures.mjs";
import { useCustomApp } from "../helpers/custom-server.mjs";
import { Auth } from "../../server/auth.js";
import { settingsSaved } from "../helpers/menu-controls.mjs";

const app = useCustomApp({
 seed: async (store, app) => {
  const notes = await mkdtemp(join(tmpdir(), "pencils-lists-notes-"));
  app.cleanup.push(notes);
  await mkdir(join(notes, "Team"));
  await writeFile(join(notes, "Team", "note.md"), "---\nid: n-1\n---\n# Imported note\nText");
  const studio = await store.createOrganisation({ title: "Lamp studio", people: [{ id: "ines", name: "Ines Okafor", capacity: 32 }, { id: "mara", name: "Mara Lind", short_name: "MLi" }], teams: [{ id: "design", name: "Design", members: ["mara"] }] });
  const project = await store.createProject({ title: "Lamp tour", key: "LT", organisation: studio.id });
  for (const [title, tags] of [["Poster", ["access", "design", "music"]], ["Permit", ["permits", "safety", "music"]], ["Ferry", ["travel", "food", "press"]]]) await store.createTask(project.id, { title, tags });
  return { studio, project, notes };
 },
 server: (store, app) => ({ auth: new Auth(store, "local", "George"), sources: { env: { OBSIDIAN_ROOT: app.notes } } }),
});
const open = (page, section) => page.goto(`${app.base}/#project/${app.project.id}/settings/${section}`);
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".settings-content, #view-content")].every((el) => el.scrollWidth <= el.clientWidth));
const organisation = () => app.store.getOrganisation(app.studio.id);

onDevices(["desktop", "phone"], () => {
  test("a long list of tags has a filter, and a new tag shows although it does not match", { tag: "@gate" }, async ({ page, device }) => {
    await open(page, "tags");
    const rows = page.locator(".project-tag:visible"), filter = page.getByRole("searchbox", { name: "Filter tags" });
    await expect(filter).toHaveAttribute("placeholder", /^Filter \d+ tags$/);
    const all = await rows.count();
    expect(all).toBeGreaterThanOrEqual(8);
    await filter.fill("mus");
    await expect(rows).toHaveCount(1);
    await filter.fill("zebra");
    await expect(rows).toHaveCount(0);
    await expect(page.getByText("No tag has this text.")).toBeVisible();
    await page.getByLabel("New tag name", { exact: true }).fill(`light-${device}`);
    await page.getByRole("button", { name: "Add a tag", exact: true }).click();
    await expect(rows).toHaveCount(all + 1);
    await expect(filter).toHaveValue("");
    await settingsSaved(page);
    expect(await fits(page)).toBe(true);
  });

  test("a rule is a row with a switch, and its other actions are in its menu", { tag: "@gate" }, async ({ page, device }) => {
    await open(page, "automation");
    await page.getByRole("button", { name: "Add a rule", exact: true }).click();
    const name = `Late cards ${device}`;
    await page.locator('#automation-form [name="name"]').fill(name);
    await page.locator('#automation-form [name="value"]').selectOption("urgent");
    await page.locator('#automation-form [type="submit"]').click();
    const toggle = page.getByRole("switch", { name });
    await expect(toggle, "a new rule is off").not.toBeChecked();
    await expect(toggle).toHaveAccessibleDescription("When you run it, set Priority to Urgent.");
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(toggle, "the switch keeps the focus").toBeFocused();
    expect(await page.evaluate(async ([id, name]) => (await (await fetch(`/api/projects/${id}/automations`)).json()).rules.find((r) => r.name === name).enabled, [app.project.id, name])).toBe(true);
    await expect(page.locator('[data-automation="edit"]:visible'), "in the menu").toHaveCount(0);
    await page.getByLabel(`More for ${name}`).click();
    await expect(page.locator('.board-menu[open] [data-automation]')).toHaveText(["Edit rule", "Preview run", "Remove"]);
    expect(await fits(page)).toBe(true);
    await page.locator('.board-menu[open] [data-automation="remove"]').click();
    await expect(toggle).toHaveCount(0);
  });

  test("a connected source is a row with Sync now, and its other actions are in its menu", { tag: "@gate" }, async ({ page, device }) => {
    await open(page, "sources");
    await page.getByRole("button", { name: "Add a source", exact: true }).click();
    const name = `Notes ${device}`;
    await page.locator('#source-config [name="name"]').fill(name);
    await page.locator('#source-config [name="folder"]').fill("Team");
    await page.locator('#source-config [type="submit"]').click();
    const row = page.locator(".setting-row", { hasText: name });
    await expect(row).toContainText("Obsidian folder");
    await expect(row.getByRole("button", { name: `Sync ${name} now` })).toBeVisible();
    await expect(page.locator('[data-source-action="disconnect"]:visible'), "in the menu").toHaveCount(0);
    await row.getByLabel(`More for ${name}`).click();
    await expect(page.locator(".board-menu[open] [data-source-action]")).toHaveText(["Configure", "Preview mapping", /^(Pause|Turn on auto sync)$/, "Disconnect"]);
    expect(await fits(page)).toBe(true);
  });

  test("a person and a team are rows that open", { tag: "@gate" }, async ({ page, device }) => {
    await open(page, "organisation");
    const ines = page.locator('[data-person="ines"]'), design = page.locator('[data-team="design"]');
    await expect(ines.locator("summary")).toContainText("Ines Okafor");
    if (device === "desktop") {
      await expect(ines.locator("summary")).toContainText("32");
      await expect(page.locator('[data-person="mara"] summary')).toContainText("Design");
      const heads = await page.locator(".directory-head > span").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
      const cells = await ines.locator("summary > :not(.icon)").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
      expect(cells.map(Math.round), "the columns have one start").toEqual(heads.map(Math.round));
    }
    await expect(ines.getByLabel("Person name", { exact: true }), "closed").toBeHidden();
    await expect(design.locator("summary")).toContainText("1 person");
    await design.locator("summary").click();
    const member = design.getByRole("checkbox", { name: "Ines Okafor" });
    await member.check();
    await expect(design.locator("summary")).toContainText("2 people");
    await settingsSaved(page);
    expect((await organisation()).teams[0].members).toEqual(["mara", "ines"]);
    await expect(member, "the team stays open after the save").toBeVisible();
    await member.uncheck();
    await settingsSaved(page); // a name typed during the save and put back gives no change to save
    await ines.locator("summary").click();
    await ines.getByLabel("Person name", { exact: true }).fill("Ines O.");
    await expect(ines.locator("summary"), "the row follows the field").toContainText("Ines O.");
    await expect(design).toContainText("Ines O.");
    await ines.getByLabel("Person name", { exact: true }).fill("Ines Okafor");
    await settingsSaved(page);
    expect(await fits(page)).toBe(true);
  });

  test("the audit log has a heading for each day, and the time comes first", { tag: "@gate" }, async ({ page }) => {
    // The log has the changes that come through the API.
    await open(page, "tags");
    await page.evaluate((id) => fetch(`/api/projects/${id}/tasks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Quay lights" }) }), app.project.id);
    await open(page, "audit");
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
    const row = page.locator(".settings-record-list li").first();
    await expect(row).toHaveText(/^\s*\d{1,2}:\d{2}/);
    await page.getByRole("searchbox", { name: "Find an item or a person" }).fill("nobody at all");
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toHaveCount(0);
    await expect(page.getByText("No change has this text.")).toBeVisible();
    expect(await fits(page)).toBe(true);
  });
});

test("an open person stays open after the save and after the change event that follows it", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/settings/organisation`);
  const row = page.locator("[data-person]").first();
  await row.locator("summary").click();
  const day = row.getByRole("checkbox", { name: "Sat" }), was = await day.isChecked();
  // The server's event for this save asks for what changed; before, that drew the page a second time.
  const asked = page.waitForResponse((response) => response.url().includes("/delta?"));
  await day.click();
  await settingsSaved(page);
  await asked;
  // Nothing happens then, so there is no state to wait for: the redraw came within 100 ms.
  await page.waitForTimeout(500);
  await expect(row).toHaveAttribute("open", "");
  await day.click();
  await settingsSaved(page);
  expect(await day.isChecked()).toBe(was);
});
