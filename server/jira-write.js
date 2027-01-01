// A new status of an issue goes to Jira first (F0.24-65). data-sources.js then puts the issue that Jira gives back into the copy.
import { Problem } from "./problem.js";
import { ASKED, STATUS, askJira, card } from "./jira-read.js";

const GROUP = { todo: "To do", "in-progress": "In progress", done: "Done" };
const pathOf = (id) => `/rest/api/3/issue/${encodeURIComponent(id)}`;
// The steps that the workflow lets this issue take now. Each one has the name of the status that it leads to, and its own name
// too if another one leads there.
async function stepsOf(ask, id) {
  const steps = ((await ask(`${pathOf(id)}/transitions`)).transitions || []).map((step) => ({ id: String(step.id), own: String(step.name).slice(0, 100), to: String(step.to?.name || step.name).slice(0, 100), group: STATUS[step.to?.statusCategory?.key] || "todo" }));
  return steps.map((step) => ({ ...step, name: steps.filter(({ to }) => to === step.to).length > 1 ? `${step.to} (${step.own})` : step.to }));
}
export const issueSteps = async (get, key, id) => (await stepsOf(await askJira(get, key), id)).map(({ id: step, name }) => ({ id: step, name }));

// change: a status, which is a group here, or the ID of one step. seen: the revision that the person saw. The answer is the
// issue as it is now. `stale`: it was another one, so nothing is changed.
export async function changeIssue(get, key, id, { status, step }, seen) {
  const ask = await askJira(get, key), read = async () => card(await ask(`${pathOf(id)}?${new URLSearchParams({ fields: ASKED })}`), key.site), found = await read();
  if (found.revision !== seen) return { card: found, stale: true };
  if (!step && status === found.status) return { card: found };
  const fits = (await stepsOf(ask, id)).filter((one) => (step ? one.id === step : one.group === status));
  if (!fits.length) throw new Problem(400, step ? "Jira does not have this step now. Open the card again." : `Jira has no step from ${found.source.status} to ${GROUP[status]} for you.`);
  if (fits.length > 1) throw new Problem(400, `Jira has more than one step to ${GROUP[status]}: ${fits.map((one) => one.name).join(", ")}. Open the card to choose one.`);
  await ask(`${pathOf(id)}/transitions`, { transition: { id: fits[0].id } });
  // Jira has the change now. Without an answer after it, the card shows the step; its old revision makes the next change look first.
  return { card: await read().catch(() => ({ ...found, status: fits[0].group, source: { ...found.source, status: fits[0].to } })) };
}
