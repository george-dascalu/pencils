import { test, expect, onDevices, useApp } from "../fixtures.mjs";
const app = useApp(async store => ({ project: await store.createProject({ title: "Desktop layouts" }) }));
onDevices(["desktop", "narrow"], () => test("the active top tab opens layouts below the bar in one centred row, icons below 1200px and named from it, with interruptible motion @gate", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`${app.base}/#project/${app.project.id}/list`);
  const tab = page.locator('.tabs [data-view="tasks"]'), planning = page.locator('.tabs [data-view="planning"]'), tray = page.locator(".layout-tray");
  await expect(tab).toHaveAttribute("aria-controls", "layout-tray");
  await expect(tray).toBeHidden();
  await tab.click();
  await expect(tray).toHaveCSS("opacity", "1");
  await expect.poll(() => tray.locator('.view-layout-switcher').evaluate(el => getComputedStyle(el).flexWrap)).toBe('nowrap');
  const rows = await tray.getByRole('button').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(rows).size).toBe(1);
  const [top, bar, panel] = await Promise.all([page.locator(".topbar").boundingBox(), page.locator(".topbar .tabs").boundingBox(), tray.boundingBox()]);
  expect(Math.abs(panel.x + panel.width / 2 - bar.x - bar.width / 2)).toBeLessThan(1);
  expect(panel.y).toBeGreaterThanOrEqual(top.y + top.height - 2);
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(page.viewportSize().width);
  const buttons = await tray.getByRole('button').evaluateAll(els => els.map(el => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, label: el.getAttribute('aria-label'), iconOnly: [...el.querySelectorAll('span')].every(span => getComputedStyle(span).display === 'none'), width: el.offsetWidth, height: el.offsetHeight })));
  // A window 1200px wide or more names the layouts (F0.23-97); a narrower one keeps square icon buttons.
  const named = page.viewportSize().width >= 1200;
  for (const button of buttons) {
    expect(button.left).toBeGreaterThanOrEqual(panel.x);
    expect(button.right).toBeLessThanOrEqual(panel.x + panel.width);
    expect(button.label).toBeTruthy();
    expect(button.iconOnly).toBe(!named);
    if (named) expect(button.width).toBeGreaterThan(button.height); else expect(button.width).toBe(button.height);
  }
  expect(await page.locator(".tabs").evaluate(el => getComputedStyle(el).overflowY)).toBe("visible");
  // Pressing the tab again while the tray closes opens it again.
  expect(await tray.evaluate(el => getComputedStyle(el).transitionDuration)).toContain("0.16s");
  await tab.click();
  expect(await tray.evaluate(el => el.inert)).toBe(true);
  expect(await tray.evaluate(el => el.getAnimations().length)).toBeGreaterThan(0);
  await tab.click();
  await expect(tray).toHaveCSS("opacity", "1");
  expect(await tray.evaluate(el => el.inert)).toBe(false);
  await tray.getByRole("button", { name: "Tree", exact: true }).click();
  await expect(page).toHaveURL(/\/tree$/);
  await expect(tray).toBeHidden();
  await tab.click();
  await page.keyboard.press("Escape");
  await expect(tab).toBeFocused();
  await expect(tray).toBeHidden();
  await tab.press("ArrowDown");
  await expect(tray.getByRole("button").first()).toBeFocused();
  await page.locator(".breadcrumb strong").click();
  await expect(tray).toBeHidden();
  await planning.click();
  await planning.click();
  await expect(tray.getByRole("button", { name: "Timeline", exact: true })).toBeVisible();
  await planning.click();
  await expect(tray).toBeHidden();
  // Reduced motion opens and closes it at once.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await planning.click();
  await expect(tray).toBeVisible();
  expect(await tray.evaluate(el => el.getAnimations().length)).toBe(0);
  await planning.click();
  await expect(tray).toBeHidden();
}));
