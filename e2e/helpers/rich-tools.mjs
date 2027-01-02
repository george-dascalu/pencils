// A tool of the text in a card: `scope` is the description, a note or a comment form. The tools of the "…" menu need the menu first
// (F0.24-98), and the description shows its tools while a person writes in it (F0.24-99).
export async function richTool(scope, name, act = "click") {
  const tool = scope.getByRole("button", { name, exact: true }), more = scope.locator(".rich-more-menu > summary");
  if (!(await tool.isVisible())) {
    if (!(await more.isVisible())) await scope.locator(".inline-rich")[act]();
    await more[act]();
  }
  await tool[act]();
}
