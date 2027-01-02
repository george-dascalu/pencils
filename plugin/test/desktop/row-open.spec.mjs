// In a project without card types, a List row with its ID hidden has a button that opens the card (F0.25-35).
import { test, expect } from "@playwright/test";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { inTab, noFaults, openPlace, page, rows, shot, useObsidian } from "./obsidian.mjs";

useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils")), { id } = (await store.list()).projects[0];
  await store.mutate(async () => {
    const { project } = await store.snapshot(id);
    await store.updateProject(id, { revision: project.revision, schema: { ...project.schema, off: ["type"] } });
  });
  store.close();
});

test("a row without a type and an ID opens its card", async () => {
  await openPlace("List");
  await rows().first().waitFor({ timeout: 10000 });
  await inTab().locator("[data-card-ids]").dispatchEvent("click"); // its bar waits behind a button in the header
  await expect(rows().first().locator(".task-id")).toBeHidden();
  await shot(page, "row-open");
  const title = await rows().first().locator('[data-row-field="title"]').inputValue();
  await rows().first().getByRole("button", { name: `Open ${title}`, exact: true }).click();
  await expect(page.locator(".pencils-card .pencils-head h1")).toHaveText(title); // a card opens as its note
  noFaults();
});
