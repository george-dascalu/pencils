import {chooseCardPane} from '../helpers/card-panes.mjs';
// AGENTS.md: on touch screens, only a tap on a text field may open the keyboard. Opening a
// task, its comments, Markdown modes, New, the document list and document modes never focus
// a text field, even briefly, on phones and tablets; direct taps still edit, and desktop keeps
// title and editor autofocus.
import { test, expect, useApp } from "../fixtures.mjs";
import { newCard } from "../helpers/new-card.mjs";
import { richTool } from "../helpers/rich-tools.mjs";

const app = useApp(async (store) => {
  const project = await store.demo();
  const doc = await store.createDocument(project.id, { title: "Focus check", body: "# Focus check\n\nTap here to edit.\n\n## Next steps\n\nKeep the keyboard closed while browsing." });
  return { project, doc };
});

// Record every focus that would open a keyboard.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    window.textFocusEvents = [];
    document.addEventListener("focusin", (event) => {
      const el = event.target;
      if (el.isContentEditable || el.matches("textarea,input:not([type=checkbox],[type=radio],[type=hidden],[type=file],[type=range],[type=color])"))
        window.textFocusEvents.push(el.getAttribute("aria-label") || el.name || el.id || el.tagName);
    });
  });
});

for (const [device, width] of [["phone", 390], ["ipad-portrait", 834], ["desktop", 1440]]) {
  test.describe(`${width}px ${device}`, () => {
    test.use({ device, viewportSize: { width, height: 900 } });
    const touch = device !== "desktop";
    const base = () => `${app.base}/#project/${app.project.id}/`;
    const click = (locator) => (touch ? locator.tap() : locator.click());
    const focused = (locator) => expect(locator).toBeFocused();
    // The action may not focus a text field, not even for a moment, on touch screens.
    async function passive(page, action, label) {
      await page.evaluate(() => (window.textFocusEvents = []));
      await action();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      if (touch) expect(await page.evaluate(() => window.textFocusEvents), `${width}: ${label} must not briefly focus a text field`).toEqual([]);
    }

    test("opening tasks, comments, Markdown modes and New leaves the keyboard closed", async ({ page }) => {
      const closeTask = () => click(page.locator('.task-dialog [data-action="dialog-close"]'));
      await page.goto(base() + "list");
      const opener = page.locator(".task-row .phone-task-open:visible, .task-row .task-id:visible").first();
      await opener.waitFor();
      await passive(page, async () => { await click(opener); await page.locator("#task-form").waitFor(); }, "Open task");
      const title = page.locator('#task-form [name="title"]');
      if (!touch) await expect(title, "Desktop title autofocus remains available").toBeFocused();
      await click(title);
      await expect(title, "Direct taps can edit task titles").toBeFocused();
      expect(await page.evaluate(() => window.textFocusEvents), "the focus recorder sees text fields").not.toEqual([]);
      const description = page.locator("#task-form .task-description");
      await click(description.locator(".inline-rich")); // its tools show while a person writes in it (F0.24-99)
      await passive(page, () => richTool(description, "Markdown", touch ? "tap" : "click"), "Task Markdown mode");
      await passive(page, async () => { await chooseCardPane(page, 'comments'); await page.locator(".task-comments-panel").waitFor(); }, "Open comments");
      const comment = page.locator(".task-comments-panel .inline-rich");
      await click(comment);
      await focused(comment);
      await passive(page, () => richTool(page.locator(".task-comments-panel"), "Markdown", touch ? "tap" : "click"), "Comment Markdown mode");
      await closeTask();
      await passive(page, async () => { await newCard(page, { tap: touch }); await page.locator("#task-form").waitFor(); }, "New card");
      await closeTask();
    });

    test("the document list, document modes and New document leave the keyboard closed", async ({ page }) => {
      await page.goto(base() + "documents/" + app.doc.id);
      await page.locator(".cm-content").waitFor();
      // Since 0.20.96 the document list has a page of its own, opened from the open Documents
      // tab, or on touch screens from its tray.
      async function list() {
        await click(page.locator('.tabs [data-view="documents"]'));
        await click(page.locator(".layout-tray").getByRole("button", { name: "Documents", exact: true }));
        await page.locator("#list-panel:not([hidden])").waitFor();
      }
      await passive(page, list, "Open the document list");
      const search = page.locator("#document-search");
      await click(search);
      await focused(search);
      await page.keyboard.press("Escape");
      await page.locator("#list-panel").waitFor({ state: "hidden" });
      async function mode(name) {
        // Touch screens choose the view from the Documents tab's tray (owner request, 30 Oct;
        // iPad since 0.20.25); the bar steps aside while typing, so the keyboard is dismissed first.
        // Other screens choose it from Document tools (⋯, since 0.20.68).
        if (touch) {
          await page.evaluate(() => document.activeElement?.blur());
          await click(page.locator('.tabs [data-view="documents"]'));
        } else await click(page.getByRole("button", { name: "Document tools", exact: true }));
        await click(page.getByRole("button", { name, exact: true }));
      }
      await passive(page, () => mode("Source"), "Document Source mode");
      if (!touch) await focused(page.locator(".cm-content"));
      await click(page.locator(".cm-line").first());
      await expect(page.locator(".cm-content"), "Direct taps can edit Markdown").toBeFocused();
      await passive(page, () => mode("Live preview"), "Document Live preview mode");
      await passive(page, () => mode("Reading"), "Document Reading mode");
      await passive(page, () => mode("Source"), "Document Source after Reading");
      await list();
      // Since 0.19.31 the document bar has no title field: a new document opens the Rename
      // panel, which leaves the keyboard closed on touch and focuses the name on desktop.
      const name = page.getByRole("dialog", { name: "Rename document", exact: true }).getByLabel("Document name", { exact: true });
      await passive(page, async () => {
        await click(page.getByRole("button", { name: "New document", exact: true }));
        await expect(name).toHaveValue("Untitled document");
      }, "New document");
      if (!touch) await focused(name);
    });
  });
}
