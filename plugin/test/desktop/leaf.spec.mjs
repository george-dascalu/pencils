// A Leaf in Obsidian: one tab over the cards of several projects (F0.24-59).
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { inTab, noFaults, page, panel, rows, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let garden, house, kitchen;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils"));
  garden = await store.createProject({ title: "Garden", key: "GAR" });
  house = await store.createProject({ title: "House", key: "HOU", schema: { statuses: ["idea", "todo", "built"], done: ["built"], types: ["task"], fields: [] } });
  await store.createTask(garden.id, { title: "Dig the bed", status: "todo" });
  await store.createTask(garden.id, { title: "Order seeds", status: "done" });
  kitchen = await store.createTask(house.id, { title: "Kitchen", status: "idea" });
  await store.createProject({ title: "Diary", leaf: { wells: [{ project: garden.id }] } });
  store.close();
});

test("a person makes a Leaf from the panel, works with a card of each project, and a card opens as its note", async () => {
  await panel().getByRole("button", { name: "New Leaf" }).click();
  const form = inTab().locator("#leaf-form");
  await form.getByLabel("Leaf name").fill("My week");
  await form.getByLabel("Garden").selectOption("open");
  await form.getByLabel("House").selectOption("all");
  await shot(page, "new-leaf");
  await form.getByRole("button", { name: "Create Leaf" }).click();
  await expect(tabTitle()).toHaveText("List", { timeout: 8000 });
  await expect(rows()).toHaveCount(2);
  const own = panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "My week" }) }).last();
  await expect(own.locator(".nav-file-title")).toHaveText(["Overview", "List", "Tree", "Table", "Kanban", "Calendar", "Timeline", "Capacity"]);
  // A change goes to the note of the card, in its own project.
  const note = path.join(vault, "Pencils", kitchen.file), row = inTab().locator(".task-row", { has: page.locator('[data-row-field="title"][value="Kitchen"]') });
  await row.locator('[data-row-field="status"]').selectOption("built");
  await expect.poll(() => fs.readFile(note, "utf8")).toMatch(/^status: built$/m);
  await own.scrollIntoViewIfNeeded();
  await shot(page, "leaf-list");
  // The menu of a Leaf has no document and no board.
  await own.locator(":scope > .nav-folder-title").click({ button: "right" });
  await expect(page.locator(".menu .menu-item-title")).toHaveText(["New card", "Settings of the Leaf"]);
  await page.keyboard.press("Escape");
  await row.locator(".task-id, .task-type").first().click();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("Kitchen", { timeout: 8000 });
  noFaults();
});

test("a calendar link of a Leaf shows its events, the vault has no link, and the events stay without the network", async () => {
  const day = new Date().toLocaleDateString("sv").replaceAll("-", "");
  const feed = http.createServer((_req, res) => res.end(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Team call\r\nDTSTART:${day}T100000\r\nDTEND:${day}T110000\r\nURL:https://meet.example/abc\r\nEND:VEVENT\r\nEND:VCALENDAR`));
  await new Promise((done) => feed.listen(0, "127.0.0.1", done));
  try {
    const own = panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Diary" }) }).last();
    await own.locator(":scope > .nav-folder-title").click({ button: "right" });
    await page.locator(".menu .menu-item-title", { hasText: "Settings of the Leaf" }).click();
    await page.locator(`.workspace-leaf.mod-active .view-action[aria-label="All settings"]`).click(); // the tab is narrow, so it shows one section
    await inTab().locator(".settings-navigation a", { hasText: "Wells" }).click();
    await inTab().getByRole("button", { name: "Add a calendar" }).click();
    const form = inTab().locator("#well-form");
    await expect(form).toContainText("The link stays on this device");
    await form.getByLabel("Calendar name").fill("Work");
    await form.getByLabel("Calendar link").fill(`http://127.0.0.1:${feed.address().port}/private-7781.ics`);
    await form.getByRole("button", { name: "Add the calendar" }).click();
    await expect(inTab().getByRole("switch", { name: "Work" })).toBeChecked({ timeout: 8000 });
    await expect(inTab().locator("[data-settings-save]")).toHaveText("Saved");
    await shot(page, "leaf-calendar-settings");
  } finally { feed.closeAllConnections(); await new Promise((done) => feed.close(done)); }
  for (const file of await fs.readdir(vault, { recursive: true, withFileTypes: true })) if (file.isFile()) expect(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), file.name).not.toContain("private-7781");
  // A new start of the plugin has nothing in its memory, and the calendar does not answer now.
  await page.evaluate(async () => { await app.plugins.disablePlugin("pencils"); await app.plugins.enablePlugin("pencils"); });
  const own = panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Diary" }) }).last();
  await own.locator(".nav-file-title", { hasText: "Calendar" }).click();
  await expect(inTab().locator(".calendar-event", { hasText: "Team call" }).first()).toBeVisible({ timeout: 10000 });
  await inTab().locator("[data-calendar-event]").first().click();
  await expect(inTab().getByRole("dialog", { name: "Team call" })).toContainText("Work (calendar, read-only)");
  await shot(page, "leaf-calendar");
  noFaults();
});

test("the issues of a Jira query show as cards, a press opens their details and no note, and the vault has no token", async () => {
  const issue = { id: "10", key: "OPS-10", fields: { summary: "Robot stops", status: { name: "In Review", statusCategory: { key: "indeterminate" } }, issuetype: { name: "Bug" } } };
  const jira = http.createServer((req, res) => res.writeHead(req.url.endsWith("/serverInfo") || req.headers.authorization === `Basic ${btoa("ada@example.test:private-7781")}` ? 200 : 401).end(JSON.stringify(req.url.includes("/search/") ? { issues: [issue], isLast: true } : { baseUrl: `http://${req.headers.host}` })));
  await new Promise((done) => jira.listen(0, "127.0.0.1", done));
  const own = () => panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Diary" }) }).last(), card = () => inTab().locator(".task-row", { hasText: "OPS-10" });
  try {
    await own().locator(":scope > .nav-folder-title").click({ button: "right" });
    await page.locator(".menu .menu-item-title", { hasText: "Settings of the Leaf" }).click();
    await page.locator(`.workspace-leaf.mod-active .view-action[aria-label="All settings"]`).click();
    await inTab().locator(".settings-navigation a", { hasText: "Wells" }).click();
    await inTab().getByRole("button", { name: "Add a Jira query" }).click();
    const form = inTab().locator("#well-form");
    await expect(form).toContainText("stay on this device");
    await form.getByLabel("Jira query name").fill("Robots");
    await form.getByLabel("Jira address").fill(`http://127.0.0.1:${jira.address().port}`);
    await form.getByLabel("E-mail of your Atlassian account").fill("ada@example.test");
    await form.getByLabel("API token").fill("private-7781");
    await form.getByRole("button", { name: "Add the Jira query" }).click();
    await expect(inTab().getByRole("switch", { name: "Robots" })).toBeChecked({ timeout: 8000 });
    await expect(inTab().locator("[data-settings-save]")).toHaveText("Saved");
    await own().locator(".nav-file-title", { hasText: "List" }).click();
    await expect(card()).toBeVisible({ timeout: 8000 });
    await shot(page, "leaf-jira");
  } finally { jira.closeAllConnections(); await new Promise((done) => jira.close(done)); }
  for (const file of await fs.readdir(vault, { recursive: true, withFileTypes: true })) if (file.isFile()) expect(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), file.name).not.toMatch(/private-7781|ada@example|Robot stops/);
  // A new start: the copy of this device has the cards also when Jira does not answer.
  await page.evaluate(async () => { await app.plugins.disablePlugin("pencils"); await app.plugins.enablePlugin("pencils"); });
  await own().locator(".nav-file-title", { hasText: "List" }).click();
  await expect(card()).toBeVisible({ timeout: 10000 });
  await card().locator(".task-id, .task-type").first().click();
  await expect(inTab().getByRole("dialog", { name: "Robot stops" })).toContainText("Robots (Jira, read-only)");
  await expect(page.locator(".pencils-card")).toHaveCount(0);
  await shot(page, "leaf-jira-details");
  noFaults();
});

test("a list of notes shows notes of the vault, a press opens the note, and a changed note changes its card", async () => {
  const own = () => panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: "Diary" }) }).last();
  const card = (title) => page.locator("iframe[data-page]:visible").contentFrame().locator(".task-row", { hasText: title }); // the note beside it is the active tab
  await page.evaluate(async () => {
    await app.vault.createFolder("Reading");
    await app.vault.create("Reading/Dune.md", "---\nstatus: Reading\ndue: 2027-01-20\n---\nA desert. #book");
    await app.vault.create("Loose.md", "Also a #book/novel");
    await app.vault.create("Reading/Other.md", "No tag");
  });
  await own().locator(":scope > .nav-folder-title").click({ button: "right" });
  await page.locator(".menu .menu-item-title", { hasText: "Settings of the Leaf" }).click();
  await page.locator(`.workspace-leaf.mod-active .view-action[aria-label="All settings"]`).click();
  await inTab().locator(".settings-navigation a", { hasText: "Wells" }).click();
  await inTab().getByRole("button", { name: "Add a note list" }).click();
  const form = inTab().locator("#well-form"), send = form.getByRole("button", { name: "Add the note list" });
  await form.getByLabel("Note list name").fill("Books");
  await form.getByLabel("Folder").fill("Nowhere");
  await send.click();
  await expect(form.getByRole("alert")).toContainText('no folder "Nowhere" in this vault');
  await form.getByLabel("Folder").fill("");
  await form.getByLabel("Tag").fill("#book");
  await send.click();
  await expect(inTab().getByRole("switch", { name: "Books" })).toBeChecked({ timeout: 8000 });
  await expect(inTab().locator("[data-settings-save]")).toHaveText("Saved");
  await own().locator(".nav-file-title", { hasText: "List" }).click();
  await expect(card("Dune").locator(".row-status .field-chip")).toHaveText("Reading", { timeout: 8000 });
  await expect(card("Loose")).toBeVisible();
  await expect(card("Other")).toHaveCount(0);
  await shot(page, "leaf-notes");
  const tabs = () => page.evaluate(() => app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view.file?.path));
  await card("Dune").locator('[data-action="task-open"]:visible').first().click();
  await expect.poll(tabs).toEqual(["Reading/Dune.md"]);
  await card("Loose").locator('[data-action="task-open"]:visible').first().click();
  await expect.poll(tabs).toEqual(["Loose.md"]); // the notes share one tab beside the list
  // A new name of the note keeps its tab, and its card has the new name.
  await page.evaluate(() => app.fileManager.renameFile(app.vault.getFileByPath("Loose.md"), "Free.md"));
  await expect(card("Free")).toBeVisible({ timeout: 8000 });
  await card("Dune").locator('[data-action="task-open"]:visible').first().click();
  await expect.poll(tabs).toEqual(["Reading/Dune.md"]);
  await page.evaluate(() => app.fileManager.processFrontMatter(app.vault.getFileByPath("Reading/Dune.md"), (props) => { props.status = "Finished"; }));
  await expect(card("Dune").locator(".row-status .field-chip")).toHaveText("Finished", { timeout: 8000 });
  await page.evaluate(() => app.vault.delete(app.vault.getFileByPath("Free.md")));
  await expect(card("Free")).toHaveCount(0, { timeout: 8000 });
  noFaults();
});

test("an address that goes on to another one gets no token there", async () => {
  const seen = [], other = http.createServer((req, res) => { seen.push(req.headers.authorization); res.writeHead(200).end(JSON.stringify({ baseUrl: `http://${req.headers.host}` })); }), jira = http.createServer((req, res) => res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}${req.url}` }).end());
  await Promise.all([other, jira].map((server) => new Promise((done) => server.listen(0, "127.0.0.1", done))));
  try {
    const answer = await page.evaluate(async (site) => app.plugins.plugins.pencils.store.wells.prepare("o-default", { kind: "jira", title: "Moved", site, email: "ada@example.test", token: "private-7781", jql: "x" }).then(() => "saved", (error) => error.message), `http://127.0.0.1:${jira.address().port}`);
    expect(answer).toContain("goes on to another one");
    expect(seen).toEqual([undefined]); // Obsidian follows the redirect, also with a token
  } finally { for (const server of [other, jira]) { server.closeAllConnections(); await new Promise((done) => server.close(done)); } }
});
