import { expect } from "@playwright/test";

// The card editor shows its dates as one value; its button opens the fields (F0.24-74). Tests that set a
// date, a time or the repeat of the open card open them first.
export async function openDates(page) {
  const button = page.locator("#task-form [data-task-dates-open]");
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  const panel = page.locator("#task-form .task-dates-popover");
  await panel.waitFor();
  return panel;
}
// The card editor has one row for each of the named fields, in that order, with the name at the left and
// the value at the right, and no row for another field.
export async function expectFieldRows(page, names, where = "") {
  const rows = await page.locator("#task-form .task-metadata").evaluate((el) => [...el.querySelectorAll(".field-name")].filter((name) => name.getClientRects().length).map((name) => {
    const n = name.getBoundingClientRect(), v = name.nextElementSibling.getBoundingClientRect();
    return { name: name.textContent, left: n.x, right: n.right, top: n.y, middle: n.y + n.height / 2, value: v.x, from: v.y, to: v.bottom };
  }));
  expect(rows.map((row) => row.name), where).toEqual(names);
  rows.forEach((row, i) => {
    const what = `${row.name} ${where}`;
    expect(Math.abs(row.left - rows[0].left), `${what}: the names share a column`).toBeLessThanOrEqual(1);
    expect(Math.abs(row.value - rows[0].value), `${what}: the values share a column`).toBeLessThanOrEqual(1);
    expect(row.right, `${what}: the name is before its value`).toBeLessThanOrEqual(row.value + 1);
    expect(row.from <= row.middle && row.middle <= row.to, `${what}: the name is on the line of its value`).toBe(true);
    if (i) expect(row.top, `${what}: below ${rows[i - 1].name}`).toBeGreaterThanOrEqual(rows[i - 1].to - 1);
  });
}
