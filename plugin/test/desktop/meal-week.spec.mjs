// The week of a meal plan in Obsidian: a meal goes into the note of the plan, and a link in it opens the recipe.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { addDays } from "../../../public/tracker-model.js";
import { localDate } from "../../../public/task-visibility.js";
import { inTab, noFaults, note, openPlace, phone, shot, page, tabTitle, useObsidian } from "./obsidian.mjs";

const today = localDate();
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), project = (await store.list()).projects[0];
  await store.mutate(async () => {
    await store.createDocument(project.id, { title: "Lentil soup", body: "Lentils and carrots.\n" });
    await store.createTask(project.id, { title: "Meal plan", type: "tracker", log: ["Breakfast: text", "Lunch: text", "Dinner: text"], show: "week", body: `Our plan.\n\n- ${addDays(today, -7)} Lunch: Salad\n- ${today} Breakfast: [[Lentil soup]]\n` });
  });
  store.close();
});
const cell = (field) => inTab().locator(`.tracker-week .week-cell[data-day="${today}"][data-field="${field}"]`);

for (const device of ["desktop", "phone"]) test(`a meal goes into its note, and a link opens the recipe (${device})`, async () => {
  if (device === "phone") await phone();
  await openPlace("Overview");
  const file = await note("Meal plan"), before = await fs.readFile(file, "utf8");
  await cell("Lunch").locator(".week-open").click();
  await expect(inTab().getByRole("listbox").getByRole("option")).toHaveText(["Salad1 time", "Lentil soup"]);
  await inTab().locator(".week-input").fill("Rice, beans");
  await shot(page, `meal-week-${device}`);
  await inTab().locator(".week-input").press("Enter");
  await expect.poll(() => fs.readFile(file, "utf8")).toContain(`\nOur plan.\n\n- ${addDays(today, -7)} Lunch: Salad\n- ${today} Breakfast: [[Lentil soup]], Lunch: Rice, beans\n`);
  const lines = (text) => text.split("\n").filter((line) => !/^(updated|- \d)/.test(line));
  expect(lines(await fs.readFile(file, "utf8"))).toEqual(lines(before));
  await expect(cell("Dinner").locator("input")).toBeFocused();
  await cell("Dinner").locator("input").press("Escape");
  await cell("Breakfast").getByRole("button", { name: "Lentil soup", exact: true }).click();
  await expect(tabTitle()).toHaveText("Lentil soup");
  noFaults();
});
