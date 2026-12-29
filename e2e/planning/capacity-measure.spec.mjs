// UX review, 29 December 2026: Capacity opened on Card count, which has no limit to be over, so a
// project that plans in hours read "0 over limit" while a person had 30 hours of work in 24.
// With no measure chosen yet, Capacity opens in hours when the project's cards have estimates.
import { test, expect, useApp } from "../fixtures.mjs";
import { reveal } from "../helpers/menu-controls.mjs";

const iso = (d) => d.toLocaleDateString("en-CA");
const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
const friday = new Date(monday); friday.setDate(monday.getDate() + 4);
const app = useApp(async (store) => {
  const organisation = await store.createOrganisation({ title: "Hours", people: [{ id: "yuki", name: "Yuki", capacity: 24 }], teams: [{ id: "crew", name: "Crew", members: ["yuki"] }] });
  const estimated = await store.createProject({ title: "Estimated", organisation: organisation.id, teams: ["crew"] });
  await store.createTask(estimated.id, { title: "Big job", assignee: "Yuki", start: iso(monday), due: iso(friday), estimate: 30 });
  const counted = await store.createProject({ title: "Counted", organisation: organisation.id, teams: ["crew"] });
  await store.createTask(counted.id, { title: "Small job", assignee: "Yuki", start: iso(monday), due: iso(friday) });
  return { estimated, counted };
});
const open = async (page, project) => {
  await page.goto(`${app.base}/#project/${project.id}/capacity`);
  await page.locator(".capacity-table").waitFor();
};

test("Capacity opens in hours when cards have estimates, and counts who is over", async ({ page }) => {
  await open(page, app.estimated);
  await expect(page.locator(".capacity-summary")).toContainText("1 over limit");
  await expect(page.locator(".capacity-table")).toContainText("6 over limit");
  await expect(await reveal(page.locator("#capacity-unit"))).toHaveValue("hours");
});

test("Capacity counts cards when no card has an estimate, and keeps a chosen measure", async ({ page }) => {
  await open(page, app.counted);
  await expect(await reveal(page.locator("#capacity-unit"))).toHaveValue("tasks");
  await open(page, app.estimated);
  await (await reveal(page.locator("#capacity-unit"))).selectOption("tasks");
  await expect(page.locator(".capacity-summary")).toContainText("0 over limit");
  await page.reload();
  await page.locator(".capacity-table").waitFor();
  await expect(await reveal(page.locator("#capacity-unit")), "the person's own choice stays").toHaveValue("tasks");
});
