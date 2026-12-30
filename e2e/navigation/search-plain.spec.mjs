// Owner request, 30 December 2026 (direction 4 of the UI review): Search marks the found word, and a
// result is an entry with its icon at the left, without a line between two.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { axeViolations } from "../helpers/documents.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Harbour", key: "HF" });
  await store.createTask(project.id, { title: "Agree the stage count & <b>power</b>", status: "in-progress" });
  await store.createTask(project.id, { title: "Backstage passes for the stage crew" });
  await store.createDocument(project.id, { title: "Programme outline", body: "Each stage has one manager." });
  return { project };
});
const colour = (page, value) => page.evaluate((value) => {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.backgroundColor = value;
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return computed;
}, value);

onDevices(["desktop", "ipad", "phone"], () => test("Search marks the found word in the title and in the text around it @gate", async ({ page, device }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(".topbar .tabs").getByRole("button", { name: "Search", exact: true }).click();
  const field = page.locator("#global-search-input"), results = page.locator("#global-search-results .search-result");
  const found = (text) => results.filter({ hasText: text });
  await field.fill("STAGE");
  await expect(results).toHaveCount(3);
  await expect(found("Agree the").locator("strong mark")).toHaveText(["stage"]);
  await expect(found("Agree the").locator("strong"), "the title's own characters are text").toContainText("Agree the stage count & <b>power</b>");
  await expect(found("Backstage").locator("strong mark"), "only the start of a word, as the search finds it").toHaveText(["stage"]);
  await expect(found("Agree the").locator("span").first(), "the status has its name").toContainText("In progress");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => window.PencilsAppearance.write({ look: "default", theme }), theme);
    const marks = page.locator(device === "phone" ? ".search-result strong mark" : ".search-result mark");
    expect(await marks.evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).backgroundColor))]), theme).toEqual([await colour(page, "var(--hl)")]);
    expect(await axeViolations(page, "dialog.search-dialog"), theme).toEqual([]);
  }
  expect(await results.evaluateAll((els) => els.map((el) => getComputedStyle(el).borderBottomWidth)), "no line between two results").toEqual(["0px", "0px", "0px"]);
  // The icon has a column of its own, so all titles start at one place.
  const lefts = await results.evaluateAll((els) => els.map((el) => [el.querySelector(".icon"), el.querySelector("strong")].map((part) => Math.round(part.getBoundingClientRect().left))));
  expect(new Set(lefts.map(String)).size).toBe(1);
  expect(lefts[0][1]).toBeGreaterThan(lefts[0][0] + 16);
  // Letters that mean something in a pattern are only letters.
  await field.fill("power (");
  await expect(found("Agree the").locator("strong mark")).toHaveText(["power"]);
  // The search splits what you type at each sign, and so does the mark; the longest word wins.
  await field.fill("stage-crew");
  await expect(found("Backstage").locator("strong mark")).toHaveText(["stage", "crew"]);
  await field.fill("sta stage,");
  await expect(found("Agree the").locator("strong mark")).toHaveText(["stage"]);
}));
