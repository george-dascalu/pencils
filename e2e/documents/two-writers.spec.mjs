// Two pages with the same document or card open (review of the store's 409 rules): nothing one
// page saves is lost without a sign in the other. The other page shows the change before its own
// save, combines edits to different fields, or keeps its text on screen and asks for a review.
import { test as base, expect, useApp } from "../fixtures.mjs";
import { renameDocument } from "../helpers/documents.mjs";

const app = useApp(async (store) => ({ project: await store.createProject({ title: "Two writers", key: "TW" }) }));
// The second page, in the same browser context. The fixtures watch only `page`.
const test = base.extend({
  other: async ({ context, page: _ }, use) => {
    const other = await context.newPage(), errors = [];
    other.on("pageerror", (error) => errors.push(error.message));
    await use(other);
    expect(errors, "no page errors in the second page").toEqual([]);
  },
});

const savedDocument = (id) => app.store.getDocument(app.project.id, id);
const savedCard = async (id) => (await app.store.snapshot(app.project.id)).tasks.find((t) => t.id === id);
const text = (page) => page.getByRole("textbox", { name: "Document content", exact: true });
const title = (page) => page.locator("#task-form [name=title]");
const status = (page) => page.locator("#task-form [data-autosave-status]");
const description = (page) => page.locator('[aria-label="Card description"]');

async function openDocument(pages) {
  const doc = await app.store.createDocument(app.project.id, { title: "Shared plan", body: "Shared text." });
  for (const page of pages) {
    await page.goto(`${app.base}/#project/${app.project.id}/documents/${doc.id}`);
    await expect(text(page)).toContainText("Shared text.");
  }
  return doc;
}
async function openCard(pages) {
  const card = await app.store.createTask(app.project.id, { title: "Shared card", body: "Shared description" });
  for (const page of pages) {
    await page.goto(`${app.base}/#project/${app.project.id}/list`);
    await page.locator(`[data-action=task-open][data-id="${card.id}"]`).first().click();
    await expect(title(page)).toHaveValue("Shared card");
  }
  return card;
}

test("a document open in a second page shows the first page's text before the second page edits it", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  await text(page).fill("Text from page A.");
  await expect(text(other)).toContainText("Text from page A.");
  await text(other).press("ControlOrMeta+End");
  await other.keyboard.type(" Then page B.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Text from page A. Then page B.");
});

test("a document's text changed in both pages is refused in the second, which keeps its text", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  // The cursor in the text holds back the live update.
  await text(other).focus();
  await text(page).fill("Text from page A.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Text from page A.");
  await text(other).fill("Text from page B.");
  await expect(other.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your unsaved edits.");
  await expect(other.locator("[data-document-recovery]")).toBeVisible();
  await expect(text(other)).toContainText("Text from page B.");
  expect((await savedDocument(doc.id)).body).toBe("Text from page A.");
});

test("a document renamed in one page keeps its new name while the other page types", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  await text(other).press("ControlOrMeta+End");
  await renameDocument(page, "Renamed in page A");
  await expect.poll(async () => (await savedDocument(doc.id)).title).toBe("Renamed in page A");
  await other.keyboard.type(" One.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Shared text. One.");
  expect((await savedDocument(doc.id)).title, "The first save combines both edits").toBe("Renamed in page A");
  await other.keyboard.type(" Two.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Shared text. One. Two.");
  expect((await savedDocument(doc.id)).title).toBe("Renamed in page A");
});

test("the Rename panel starts from the name that the other page saved", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  await text(other).press("ControlOrMeta+End");
  await renameDocument(page, "Renamed in page A");
  await expect.poll(async () => (await savedDocument(doc.id)).title).toBe("Renamed in page A");
  await other.keyboard.type(" One.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Shared text. One.");
  // Page B opens Rename and confirms the name that it shows.
  await other.locator('.document-heading [data-document-action="tools"]').click();
  await other.getByRole("dialog", { name: "Document tools", exact: true }).getByRole("button", { name: "Rename", exact: true }).click();
  const panel = other.getByRole("dialog", { name: "Rename document", exact: true });
  await expect(panel.getByLabel("Document name", { exact: true })).toHaveValue("Renamed in page A");
  await panel.getByRole("button", { name: "Rename", exact: true }).click();
  await panel.waitFor({ state: "hidden" });
  await text(other).press("ControlOrMeta+End");
  await other.keyboard.type(" Two.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Shared text. One. Two.");
  expect((await savedDocument(doc.id)).title).toBe("Renamed in page A");
});

test("a document's text from one page survives a rename and later typing in the other page", async ({ page, other }) => {
  const doc = await openDocument([page, other]);
  // The cursor in the text holds back the live update.
  await text(other).press("ControlOrMeta+End");
  await text(page).fill("Text from page A.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Text from page A.");
  // What the Rename panel does when it saves. The panel itself takes the cursor out of the text.
  await other.evaluate(() => {
    const field = document.querySelector("#document-form").elements.title;
    field.value = "Renamed in page B";
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(async () => (await savedDocument(doc.id)).title).toBe("Renamed in page B");
  expect((await savedDocument(doc.id)).body, "The rename combines both edits").toBe("Text from page A.");
  await expect(text(other)).toContainText("Shared text.");
  // Page B still shows the old text. An edit of it is an edit of that old text: it goes to review.
  await other.keyboard.type(" Then page B.");
  await expect(other.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your unsaved edits.");
  await expect(text(other)).toContainText("Shared text. Then page B.");
  expect((await savedDocument(doc.id)).body).toBe("Text from page A.");
});

// Page A's text is in the file. Page B renames the document: its save merges, and it still shows the old text.
async function oldText(page, other) {
  const doc = await openDocument([page, other]);
  await text(other).press("ControlOrMeta+End");
  await text(page).fill("Text from page A.");
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe("Text from page A.");
  await other.evaluate(() => {
    const field = document.querySelector("#document-form").elements.title;
    field.value = "Renamed in page B";
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(async () => (await savedDocument(doc.id)).title).toBe("Renamed in page B");
  return doc;
}
// Page B shows old text, edits it, and gets the review message. Page A's text is in the file.
async function staleEdit(page, other) {
  const doc = await oldText(page, other);
  await other.keyboard.type(" Then page B.");
  await expect(other.locator("[data-document-save]")).toHaveText("This document changed elsewhere. Review your unsaved edits.");
  await other.locator("[data-document-recovery]").click();
  await expect(other.locator(".recovery-item .conflict-values")).toContainText("Text from page A.");
  return doc;
}
// After the review the document shows the text that is in the file, and typing continues from it.
async function continues(other, doc, shown, typed) {
  await expect(other.getByText("No unsaved changes in this browser.")).toBeVisible();
  await other.locator("[data-action=dialog-close]").first().click();
  await expect(text(other)).toContainText(shown);
  await expect(other.locator("[data-document-save-problem]")).toBeHidden();
  await text(other).press("ControlOrMeta+End");
  await other.keyboard.type(typed);
  await expect.poll(async () => (await savedDocument(doc.id)).body).toBe(`${shown}${typed}`);
  await expect(other.locator("[data-document-save-problem]")).toBeHidden();
}

test("after 'Use server edits' the document shows the other page's text, and typing keeps it", async ({ page, other }) => {
  const doc = await staleEdit(page, other);
  await other.locator("[data-feature=resolve-remote]").click();
  await continues(other, doc, "Text from page A.", " More from B.");
});

test("after 'Use my edits' the document keeps this page's text, and typing continues", async ({ page, other }) => {
  const doc = await staleEdit(page, other);
  await other.locator("[data-feature=resolve-local]").click();
  await continues(other, doc, "Shared text. Then page B.", " More from B.");
});

test("after 'Discard draft' the document shows the other page's text, and typing keeps it", async ({ page, other }) => {
  const doc = await staleEdit(page, other);
  await other.locator("[data-feature=draft-discard]").click();
  await other.getByRole("button", { name: "Discard draft", exact: true }).last().click();
  await continues(other, doc, "Text from page A.", " More from B.");
});

// Page B shows a document in its second pane. Page A's text is in the file. Page B types in the pane's old text, and gets the review message.
async function stalePane(page, other) {
  const make = (title, body) => app.store.createDocument(app.project.id, { title, body });
  const paned = await make("In the second pane", "Pane text."), first = await make("In the first pane", "First text.");
  // Page A opens its document first: the pages share one browser storage, and a document that opens ends a split that shows it.
  await page.goto(`${app.base}/#project/${app.project.id}/documents/${paned.id}`);
  await expect(text(page)).toContainText("Pane text.");
  for (const doc of [paned, first]) {
    await other.goto(`${app.base}/#project/${app.project.id}/documents/${doc.id}`);
    await expect(text(other)).toContainText(doc.body);
  }
  await other.locator('#document-form [data-document-action="tools"]').click();
  await other.getByRole("dialog", { name: "Document tools" }).getByRole("button", { name: "Split side by side", exact: true }).click();
  const pane = other.getByRole("region", { name: "Second document" }), content = pane.locator(".cm-content");
  await content.click();
  await other.keyboard.press("ControlOrMeta+End");
  await text(page).fill("Text from page A.");
  await expect.poll(async () => (await savedDocument(paned.id)).body).toBe("Text from page A.");
  await other.keyboard.type(" Then page B.");
  await expect(pane.locator("[data-pane-save-problem]")).toContainText("This document changed elsewhere.");
  return { paned, pane, content };
}

test("after 'Use server edits' for the document in the second pane, the pane shows the other page's text", async ({ page, other }) => {
  const { paned, pane, content } = await stalePane(page, other);
  await pane.getByRole("button", { name: "Review unsaved edits", exact: true }).click();
  await other.locator("[data-feature=resolve-remote]").click();
  await expect(other.getByText("No unsaved changes in this browser.")).toBeVisible();
  await other.locator("[data-action=dialog-close]").first().click();
  // The pane shows the file's text: one more key must not send the draft that the review dropped.
  await expect(content).toContainText("Text from page A.");
  await expect(content).not.toContainText("Then page B.");
  await content.click();
  await other.keyboard.press("ControlOrMeta+End");
  await other.keyboard.type(" More from B.");
  await expect.poll(async () => (await savedDocument(paned.id)).body).toBe("Text from page A. More from B.");
});

test("the second pane's old text, typed in again after the user took an edit back, goes to review", async ({ page, other }) => {
  const { paned, pane } = await stalePane(page, other);
  // The user takes the words back: nothing is left to review, and the file keeps page A's text.
  for (const _ of " Then page B.") await other.keyboard.press("Backspace");
  await expect(pane.locator("[data-pane-save-problem]")).toBeHidden();
  // That save ends, and with it what the queue knows of the old text. The pane still shows it.
  await expect.poll(() => other.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pencils:pending:") && !key.endsWith(":lease")).every((key) => localStorage[key] === "[]"))).toBe(true);
  await other.keyboard.type(" More from B.");
  await expect(pane.locator("[data-pane-save-problem]")).toContainText("This document changed elsewhere.");
  expect((await savedDocument(paned.id)).body).toBe("Text from page A.");
});

test("a card's title changed in both pages is refused in the second, which keeps its title", async ({ page, other }) => {
  const card = await openCard([page, other]);
  await title(page).fill("Title from page A");
  await expect.poll(async () => (await savedCard(card.id)).title).toBe("Title from page A");
  await title(other).fill("Title from page B");
  await expect(status(other)).toHaveText("Edits need review — open Recovery & backups");
  await expect(title(other)).toHaveValue("Title from page B");
  expect((await savedCard(card.id)).title).toBe("Title from page A");
});

test("a card's description from one page survives the other page's later edits", async ({ page, other }) => {
  const card = await openCard([page, other]);
  await description(page).fill("Description from page A");
  await expect.poll(async () => (await savedCard(card.id)).body).toContain("Description from page A");
  await title(other).fill("Title from page B");
  await expect.poll(async () => (await savedCard(card.id)).title).toBe("Title from page B");
  expect((await savedCard(card.id)).body, "The first save combines both edits").toContain("Description from page A");
  await expect(status(other)).toHaveText("");
  // A field that the other page did not change still saves at once.
  await title(other).fill("Second title from page B");
  await expect.poll(async () => (await savedCard(card.id)).title).toBe("Second title from page B");
  await expect(status(other)).toHaveText("");
  // Page B still shows the old description. An edit of it is an edit of that old text: it goes to review.
  await description(other).press("ControlOrMeta+End");
  await other.keyboard.type(" and page B");
  await expect(status(other)).toHaveText("Edits need review — open Recovery & backups");
  await expect(description(other)).toContainText("Shared description and page B");
  expect((await savedCard(card.id)).body).toContain("Description from page A");
});
