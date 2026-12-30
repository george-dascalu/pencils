// A project's calendar feed (server/calendar-feed.js): Settings → Connections makes a link for a calendar
// app, copies it while it's shown, replaces it and cancels it.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";
import { openSettingsPage } from "../helpers/menu-controls.mjs";

const app = useApp(async (store) => {
  const project = await store.createProject({ title: "Planner" });
  await store.createTask(project.id, { title: "Dentist", start: "2026-12-29", due: "2026-12-29", start_time: "09:00", due_time: "10:00" });
  return { project };
});

onDevices(["desktop", "phone"], () => test("a calendar link is made, copied, replaced and cancelled", async ({ page, context, request, device }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator('.main[data-layout-view="list"]').waitFor();
  await openSettingsPage(page, "sources");
  const row = page.getByRole("group", { name: "Calendar feed" });
  const button = (name) => row.getByRole("button", { name, exact: true });
  const confirm = (name) => page.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();
  await button("Create link").click();
  const field = page.getByRole("textbox", { name: "New link, shown once" });
  await expect(field).toHaveValue(new RegExp(`^${app.base}/api/calendar/[\\w-]{43}\\.ics$`));
  await expect(button("Create link")).toHaveCount(0);
  const link = await field.inputValue();
  expect(await (await request.get(link)).text()).toContain("SUMMARY:Dentist");

  // The name is left of its controls, or above them on phones, inside the page.
  const [box, controls] = await row.locator(".setting-row").first().evaluate((el) => [el, el.lastElementChild].map((e) => e.getBoundingClientRect().toJSON()));
  if (device === "phone") expect(controls.top).toBeGreaterThan(box.top + 8);
  else expect(controls.left).toBeGreaterThan(box.left + box.width / 2);
  expect(controls.right).toBeLessThanOrEqual(box.right + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await button("Copy link").click();
  await expect(page.getByText(/^(Link copied|Copy the selected link)\.$/)).toBeVisible();
  if (await page.evaluate(() => navigator.clipboard.readText().catch(() => null)) !== null)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await button("New link").click();
  await confirm("Make a new link");
  await expect(field).not.toHaveValue(link);
  const next = await field.inputValue();
  expect((await request.get(link)).status()).toBe(404);
  expect((await request.get(next)).status()).toBe(200);

  // After a reload the link is there to replace or cancel, but no longer to copy.
  await page.reload();
  await expect(button("New link")).toBeVisible();
  await expect(button("Copy link")).toHaveCount(0);
  await expect(field).toBeHidden();
  await button("Cancel link").click();
  await confirm("Cancel the link");
  await expect(button("Create link")).toBeVisible();
  expect((await request.get(next)).status()).toBe(404);

  await openSettingsPage(page, "audit");
  await expect(page.getByRole("list", { name: "Changes" }).getByRole("listitem").first()).toContainText("cancelled link Calendar feed");
}));
