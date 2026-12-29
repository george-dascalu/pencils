// Owner request, 29 October 2026 (item 19): on phones, content runs behind the floating bottom bar
// instead of stopping above it, and its end still scrolls clear of the bar. under-bar.spec.mjs
// checks every view.
import { test, expect, onDevices, useApp } from "../fixtures.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Bottom bar", key: "BB" }) }));

onDevices(["phone"], () => test("help opened from a project scrolls its end clear of the bottom bar", async ({ page }) => {
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  await page.locator(".mobile-menu").click();
  await page.locator('.phone-drawer-utilities [data-action="help"]').click();
  const help = page.locator(".help-page");
  await help.waitFor();
  await help.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const bar = await page.locator(".topbar .tabs").boundingBox();
  // The article ends the page (phones lay Help out as one grid since T80).
  await expect.poll(async () => { const box = await help.locator(".help-article").boundingBox(); return box.y + box.height; }).toBeLessThanOrEqual(bar.y);
}));
