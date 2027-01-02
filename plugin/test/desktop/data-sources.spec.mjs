// The data sources of a project in Obsidian (F0.24-59, F0.24-66 to F0.24-68): one tab with the cards of several projects, a calendar,
// a Jira query and the notes of the vault.
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { Store } from "../../../server/store.js";
import { EMAIL, TOKEN, fakeJira } from "../../../test/helpers/fake-jira.mjs";
import { inTab, noFaults, openCardsIn, page, panel, placeOf, rows, settingsWindow, shot, tabTitle, useObsidian, vault } from "./obsidian.mjs";

let garden, house, kitchen;
useObsidian(async (vault) => {
  const store = new Store(path.join(vault, "Pencils"));
  garden = await store.createProject({ title: "Garden", key: "GAR" });
  house = await store.createProject({ title: "House", key: "HOU", schema: { statuses: ["idea", "todo", "built"], done: ["built"], types: ["task"], fields: [] } });
  await store.createTask(garden.id, { title: "Dig the bed", status: "todo" });
  await store.createTask(garden.id, { title: "Order seeds", status: "done" });
  kitchen = await store.createTask(house.id, { title: "Kitchen", status: "idea" });
  await store.createProject({ title: "Diary", data_sources: [{ id: garden.id, show: "open" }] });
  store.close();
});

// The one list of the organisation, as the settings of the plugin open it.
async function openList() {
  await page.evaluate(() => { app.setting.open(); app.setting.openTabById("pencils"); });
  await (await settingsWindow()).locator(".setting-item", { hasText: "Data sources" }).getByRole("button", { name: "Open" }).click();
  await expect(inTab().locator("#settings-page-title")).toHaveText("Data sources", { timeout: 8000 });
}
const own = (title = "Diary") => panel().locator(".nav-folder", { has: page.locator(":scope > .nav-folder-title", { hasText: title }) }).last();
// A new source is on in no project: the project chooses it.
async function choose(name) {
  await expect(inTab().locator("[data-source]", { hasText: name })).toContainText("No project", { timeout: 8000 });
  await own().locator(":scope > .nav-folder-title").click({ button: "right" });
  await page.locator(".menu .menu-item-title", { hasText: "Settings of the project" }).click();
  await page.locator('.workspace-leaf.mod-active .view-action[aria-label="All settings"]').click(); // the tab is narrow, so it shows one section
  await inTab().locator(".settings-navigation a", { hasText: "Project sources" }).click();
  await inTab().getByRole("switch", { name }).click();
  await expect(inTab().locator("[data-settings-save]")).toHaveText("Saved");
}

test("a new project chooses other projects, works with a card of each, leaves one out of a view, and a card opens as its note", async () => {
  await panel().getByRole("button", { name: "New project" }).click();
  const form = inTab().locator("#project-form"), next = form.locator('.dialog-foot [type="submit"]');
  await form.getByLabel("Project name").fill("My week");
  await next.click();
  await form.getByLabel("Garden").selectOption("open");
  await form.getByLabel("House").selectOption("all");
  await shot(page, "new-project-sources");
  for (const _ of [1, 2, 3]) await next.click();
  await expect(tabTitle()).toHaveText("List", { timeout: 8000 });
  await expect(rows()).toHaveCount(2);
  await expect(own("My week").locator(".nav-file-title").first()).toHaveText("Overview");
  // A change goes to the note of the card, in its own project.
  const note = path.join(vault, "Pencils", placeOf(kitchen)), row = inTab().locator(".task-row", { has: page.locator('[data-row-field="title"][value="Kitchen"]') });
  await row.locator('[data-row-field="status"]').selectOption("built");
  await expect.poll(() => fs.readFile(note, "utf8")).toMatch(/^status: built$/m);
  await shot(page, "project-sources-list");
  await row.locator(".task-id, .task-type").first().click();
  await expect(page.locator(".pencils-card .cm-sizer > .pencils-head h1")).toHaveText("Kitchen", { timeout: 8000 });
  noFaults();
});

test("a project shows the events of a calendar link, the vault has no link, and the events stay without the network", async () => {
  const day = new Date().toLocaleDateString("sv").replaceAll("-", "");
  const feed = http.createServer((_req, res) => res.end(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Team call\r\nDTSTART:${day}T100000\r\nDTEND:${day}T110000\r\nURL:https://meet.example/abc\r\nEND:VEVENT\r\nEND:VCALENDAR`));
  await new Promise((done) => feed.listen(0, "127.0.0.1", done));
  try {
    await openList();
    await inTab().getByRole("button", { name: "Add a calendar" }).click();
    const form = inTab().locator("#data-source-form");
    await expect(form).toContainText("The link stays on this device");
    await form.getByLabel("Calendar name").fill("Work");
    await form.getByLabel("Calendar link").fill(`http://127.0.0.1:${feed.address().port}/private-7781.ics`);
    await form.getByRole("button", { name: "Add the calendar" }).click();
    await choose("Work");
    await shot(page, "data-sources-calendar-settings");
  } finally { feed.closeAllConnections(); await new Promise((done) => feed.close(done)); }
  for (const file of await fs.readdir(vault, { recursive: true, withFileTypes: true })) if (file.isFile()) expect(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), file.name).not.toContain("private-7781");
  // A new start of the plugin has nothing in its memory, and the calendar does not answer now.
  await page.evaluate(async () => { await app.plugins.disablePlugin("pencils"); await app.plugins.enablePlugin("pencils"); });
  await own().locator(".nav-file-title", { hasText: "Calendar" }).click();
  await expect(inTab().locator(".calendar-event", { hasText: "Team call" }).first()).toBeVisible({ timeout: 10000 });
  await inTab().locator("[data-calendar-event]").first().click();
  await expect(inTab().getByRole("dialog", { name: "Team call" })).toContainText("Work (calendar, read-only)");
  await shot(page, "data-sources-calendar");
  noFaults();
});

test("the issues of a Jira query show as cards, a press opens their details and no note, and the vault has no token", async () => {
  const issue = { id: "10", key: "OPS-10", fields: { summary: "Robot stops", status: { name: "In Review", statusCategory: { key: "indeterminate" } }, issuetype: { name: "Bug" } } };
  const jira = http.createServer((req, res) => res.writeHead(req.url.endsWith("/serverInfo") || req.headers.authorization === `Basic ${btoa("ada@example.test:private-7781")}` ? 200 : 401).end(JSON.stringify(req.url.includes("/search/") ? { issues: [issue], isLast: true } : { baseUrl: `http://${req.headers.host}` })));
  await new Promise((done) => jira.listen(0, "127.0.0.1", done));
  const card = () => inTab().locator(".task-row", { hasText: "OPS-10" });
  try {
    await openList();
    await inTab().getByRole("button", { name: "Add a Jira query" }).click();
    const form = inTab().locator("#data-source-form");
    await expect(form).toContainText("stay on this device");
    await form.getByLabel("Jira query name").fill("Robots");
    await form.getByLabel("Jira address").fill(`http://127.0.0.1:${jira.address().port}`);
    await form.getByLabel("E-mail of your Atlassian account").fill("ada@example.test");
    await form.getByLabel("API token").fill("private-7781");
    await form.getByRole("button", { name: "Add the Jira query" }).click();
    await choose("Robots");
    await own().locator(".nav-file-title", { hasText: "List" }).click();
    await expect(card()).toBeVisible({ timeout: 8000 });
    await shot(page, "data-sources-jira");
  } finally { jira.closeAllConnections(); await new Promise((done) => jira.close(done)); }
  for (const file of await fs.readdir(vault, { recursive: true, withFileTypes: true })) if (file.isFile()) expect(await fs.readFile(path.join(file.parentPath, file.name), "utf8"), file.name).not.toMatch(/private-7781|ada@example|Robot stops/);
  // A new start: the copy of this device has the cards also when Jira does not answer.
  await page.evaluate(async () => { await app.plugins.disablePlugin("pencils"); await app.plugins.enablePlugin("pencils"); });
  await own().locator(".nav-file-title", { hasText: "List" }).click();
  await expect(card()).toBeVisible({ timeout: 10000 });
  await card().locator(".task-id, .task-type").first().click();
  await expect(inTab().getByRole("dialog", { name: "Robot stops" })).toContainText("Robots (Jira, read-only)");
  await expect(page.locator(".pencils-card")).toHaveCount(0);
  await shot(page, "data-sources-jira-details");
  noFaults();
});

test("a list of notes shows notes of the vault, a press opens the note, and a changed note changes its card", async () => {
  const card = (title) => page.locator("iframe[data-page]:visible").contentFrame().locator(".task-row", { hasText: title }); // the note beside it is the active tab
  await page.evaluate(async () => {
    await app.vault.createFolder("Reading");
    await app.vault.create("Reading/Dune.md", "---\nstatus: Reading\ndue: 2027-01-20\n---\nA desert. #book");
    await app.vault.create("Loose.md", "Also a #book/novel");
    await app.vault.create("Reading/Other.md", "No tag");
  });
  await openList();
  await inTab().getByRole("button", { name: "Add a note list" }).click();
  const form = inTab().locator("#data-source-form"), send = form.getByRole("button", { name: "Add the note list" });
  await form.getByLabel("Note list name").fill("Books");
  await form.getByLabel("Folder").fill("Nowhere");
  await send.click();
  await expect(form.getByRole("alert")).toContainText('no folder "Nowhere" in this vault');
  await form.getByLabel("Folder").fill("");
  await form.getByLabel("Tag").fill("#book");
  await send.click();
  await choose("Books");
  await own().locator(".nav-file-title", { hasText: "List" }).click();
  await expect(card("Dune").locator(".row-status .field-chip")).toHaveText("Reading", { timeout: 8000 });
  await expect(card("Loose")).toBeVisible();
  await expect(card("Other")).toHaveCount(0);
  await shot(page, "data-sources-notes");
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
  await openCardsIn("A panel in the view"); // a note of the vault has no card editor, so it still opens as itself
  await card("Free").locator('[data-action="task-open"]:visible').first().click();
  await expect.poll(tabs).toEqual(["Free.md"]);
  await page.evaluate(() => app.fileManager.processFrontMatter(app.vault.getFileByPath("Reading/Dune.md"), (props) => { props.status = "Finished"; }));
  await expect(card("Dune").locator(".row-status .field-chip")).toHaveText("Finished", { timeout: 8000 });
  await page.evaluate(() => app.vault.delete(app.vault.getFileByPath("Free.md")));
  await expect(card("Free")).toHaveCount(0, { timeout: 8000 });
  noFaults();
});

test("with Allow changes, a card changes the properties of its note, and an issue gets its new status in Jira", async () => {
  const form = () => inTab().locator("#data-source-form");
  const row = (title) => page.locator("iframe[data-page]:visible").contentFrame().locator(".task-row", { hasText: title }), status = (title) => row(title).locator(`.row-fields [aria-label="Status for ${title}"]`);
  const list = () => own().locator(".nav-file-title", { hasText: "List" }).click();
  const note = path.join(vault, "Reading/Dune.md"), jira = await fakeJira();
  try {
    await page.evaluate(async () => { await app.vault.createFolder("Reading"); await app.vault.create("Reading/Dune.md", "---\nstatus: Want to read\ndeadline: 2027-01-20\n---\nA desert. #book"); });
    await openList();
    await inTab().getByRole("button", { name: "Add a note list" }).click();
    await form().getByLabel("Note list name").fill("Books");
    await form().getByLabel("Folder").fill("Reading");
    await form().getByRole("switch", { name: "Send changes back" }).click();
    await shot(page, "changes-form");
    await form().getByRole("button", { name: "Add the note list" }).click();
    await choose("Books");
    await list();
    await status("Dune").selectOption("in-progress", { timeout: 8000 });
    await expect.poll(() => fs.readFile(note, "utf8")).toBe("---\nstatus: In progress\ndeadline: 2027-01-20\n---\nA desert. #book");
    await expect(row("Dune").locator(".row-status .field-chip")).toHaveText("In progress");

    await openList();
    await inTab().getByRole("button", { name: "Add a Jira query" }).click();
    for (const [label, value] of [["Jira query name", "Line"], ["Jira address", jira.site], ["E-mail of your Atlassian account", EMAIL], ["API token", TOKEN]]) await form().getByLabel(label).fill(value);
    await form().getByRole("switch", { name: "Send changes back" }).click();
    await form().getByRole("button", { name: "Add the Jira query" }).click();
    await choose("Line");
    await list();
    await status("Order belts").waitFor({ state: "attached", timeout: 8000 });
    const first = row("OPS-1");
    await first.locator('.row-fields [aria-label="Status for Robot stops"]').selectOption("todo");
    await expect(first.locator(".row-status .field-chip")).toHaveText("To Do", { timeout: 8000 });
    expect(jira.writes).toEqual([["POST", "/rest/api/3/issue/1/transitions", { transition: { id: "31" } }]]); // Jira refuses the name of a browser
    // Its dates are a plan in the note of the organisation.
    await first.locator("[data-row-dates]:visible").click();
    const dates = page.locator("iframe[data-page]:visible").contentFrame().locator("#task-dates-popover");
    await dates.getByLabel("End date", { exact: true }).fill("2027-01-12");
    await dates.getByLabel("End date", { exact: true }).blur();
    await expect.poll(() => fs.readFile(path.join(vault, "Pencils/Organisations/Our organisation.md"), "utf8")).toMatch(/plan:\n\s+"?1"?:\n\s+due: "?2027-01-12/);
    await page.keyboard.press("Escape");
    await expect(first).toContainText("12 Jan");
    await shot(page, "changes-list");
  } finally { await jira.close(); }
  noFaults();
});

test("text that a person types in an open note stays when its card changes the note", async () => {
  const text = await page.evaluate(async () => {
    const file = await app.vault.create("Open.md", "---\nstatus: todo\n---\nFirst line"), leaf = app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    const { editor } = leaf.view;
    editor.replaceRange(" and more", { line: 3, ch: 10 });
    await app.plugins.plugins.pencils.store.dataSources.changeNote("Open.md", (props) => { props.status = "Done"; });
    await new Promise((done) => setTimeout(done, 2500)); // Obsidian saves typed text after two seconds
    const saved = [await app.vault.read(file), editor.getValue()];
    leaf.detach();
    return saved;
  });
  expect(text).toEqual(Array(2).fill("---\nstatus: Done\n---\nFirst line and more"));
  noFaults();
});

test("an address that goes on to another one gets no token there", async () => {
  const seen = [], other = http.createServer((req, res) => { seen.push(req.headers.authorization); res.writeHead(200).end(JSON.stringify({ baseUrl: `http://${req.headers.host}` })); }), jira = http.createServer((req, res) => res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}${req.url}` }).end());
  await Promise.all([other, jira].map((server) => new Promise((done) => server.listen(0, "127.0.0.1", done))));
  try {
    const answer = await page.evaluate(async (site) => app.plugins.plugins.pencils.store.dataSources.prepare("o-default", { kind: "jira", title: "Moved", site, email: "ada@example.test", token: "private-7781", jql: "x" }).then(() => "saved", (error) => error.message), `http://127.0.0.1:${jira.address().port}`);
    expect(answer).toContain("goes on to another one");
    expect(seen).toEqual([undefined]); // Obsidian follows the redirect, also with a token
  } finally { for (const server of [other, jira]) { server.closeAllConnections(); await new Promise((done) => server.close(done)); } }
});

test("with two organisations, the settings of the plugin ask which list to open", async () => {
  await page.evaluate(async () => {
    const { store } = app.plugins.plugins.pencils;
    await store.mutate(async () => store.createProject({ title: "Well", key: "WEL", organisation: (await store.createOrganisation({ title: "Village" })).id }));
  });
  await page.evaluate(() => { app.setting.open(); app.setting.openTabById("pencils"); });
  const settings = await settingsWindow(), row = settings.locator(".setting-item", { hasText: "Data sources" });
  await row.scrollIntoViewIfNeeded();
  await shot(settings, "data-sources-setting");
  await row.getByRole("button", { name: "Open" }).click();
  await expect(page.locator(".suggestion-item")).toHaveText(["Our organisation", "Village"]);
  await page.locator(".suggestion-item", { hasText: "Village" }).click();
  await expect(inTab().locator("#settings-page-title")).toHaveText("Data sources", { timeout: 8000 });
  await expect(inTab().locator("#settings-panel")).toContainText("There is no data source yet.");
  noFaults();
});
