import { expect } from "@playwright/test";

// A tool of the text in a card: `scope` is the description, a note or a comment form. The description shows its tools while a person
// writes in it (F0.24-99), and a tool that does not fit in the row needs the "…" menu first (F0.25-16).
export async function richTool(scope, name, act = "click") {
  const tool = scope.getByRole("button", { name, exact: true }), more = scope.locator(".rich-more-menu > summary");
  if (!(await tool.or(more).first().isVisible())) await scope.locator(".inline-rich")[act]();
  await expect(tool.or(more).first()).toBeVisible();
  if (!(await tool.isVisible())) await more[act]();
  await tool[act]();
}
