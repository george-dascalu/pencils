// The issues of a Jira Cloud query as read-only cards (F0.24-63). wells.js keeps the copy, and leaves.js shows it in a Leaf.
import { Problem } from "./problem.js";
import { schema } from "./model.js";
import { CARD_FIELDS } from "../public/card-fields.js";
import { DEFAULT_TASK_TYPES } from "../public/task-types.js";

const MOST = 1000, PAGE = 100, PAGES = 40, LONGEST = 5000; // Jira can give fewer issues than a page has, and a faulty one gives pages for ever
const ASKED = "summary,description,status,issuetype,priority,assignee,duedate,labels,parent,created,updated";
const STATUS = { new: "todo", indeterminate: "in-progress", done: "done" };
const PRIORITY = { highest: "urgent", blocker: "urgent", critical: "urgent", high: "high", major: "high", medium: "medium", low: "low", lowest: "low", minor: "low", trivial: "low" };
const HAS = ["type", "status", "priority", "assignee", "due", "parent", "tags"];
// The rules of the cards: each status of Jira is in one of three groups. Each issue keeps the name of its own status.
export const jiraSchema = (title) => ({ ...schema({ statuses: Object.values(STATUS), done: ["done"], off: CARD_FIELDS.map(([field]) => field).filter((field) => !HAS.includes(field)) }), title });

// An http address is for a test on this computer: a token must not go over a network in plain text.
export function jiraSite(value) {
  const text = String(value || "").trim();
  try {
    const url = new URL(/^[a-z]+:/i.test(text) && !/^[\w.-]+:\d+/.test(text) ? text : `https://${text}`);
    if (url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) return url.origin;
  } catch { /* the message below */ }
  throw new Problem(400, "Enter the address of your Jira, for example company.atlassian.net.");
}
export function jiraText(value) {
  const text = String(value || "").trim();
  if (!text || text.length > 2000) throw new Problem(400, "Enter a query (JQL) of up to 2,000 characters.");
  return text;
}
export const jiraWords = (node) => (typeof node?.text === "string" ? node.text : (node?.content || []).map(jiraWords).join(node?.type === "doc" ? "\n" : ""));

function refused(status, text) {
  if (status === 401 || status === 403) return "Jira refused the e-mail or the API token. A token works for one year at most: make a new one in your Atlassian account.";
  if (status === 404) return "There is no Jira at this address.";
  if (status === 429) return "Jira asks Pencils to wait.";
  if (status >= 300 && status < 400) return "This address goes on to another one. Enter the address that you see in Jira.";
  let said = "";
  if (status === 400) try { said = String(JSON.parse(text).errorMessages[0]).slice(0, 300); } catch { /* the number says it */ }
  return said ? `Jira cannot use this query: ${said}` : `Jira answered with the error ${status}.`;
}
const short = (value) => String(value || "").slice(0, 300);
function card({ id, key: name, fields: f }, site) {
  const key = short(name), type = String(f.issuetype?.name || "").toLowerCase(), body = jiraWords(f.description);
  return {
    id: String(id), kind: "task", key, title: short(f.summary || key),
    type: DEFAULT_TASK_TYPES.includes(type) ? type : f.issuetype?.hierarchyLevel > 0 ? "epic" : "task",
    status: STATUS[f.status?.statusCategory?.key] || "todo", priority: PRIORITY[String(f.priority?.name).toLowerCase()] || "none",
    assignee: short(f.assignee?.displayName), due: /^\d{4}-\d\d-\d\d$/.test(f.duedate) ? f.duedate : null, tags: (Array.isArray(f.labels) ? f.labels : []).slice(0, 50).map(short), parent: f.parent ? String(f.parent.id) : null,
    created: f.created, updated: f.updated, revision: `${f.updated} ${short(f.status?.name)}`, body: body.length > LONGEST ? `${body.slice(0, LONGEST)}…` : body,
    source: { provider: "jira", key, external_id: String(id), url: `${site}/browse/${encodeURIComponent(key)}`, status: short(f.status?.name), read_only: true },
  };
}
// get(url, headers) → { status, text }, without a redirect. The answer is the text of the copy.
export async function readJira(get, { site, email, token }, jql) {
  const plain = { accept: "application/json" }, headers = { ...plain, authorization: `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${email}:${token}`)))}` }, cards = [];
  const ask = async (path, own = headers) => {
    const { status, text } = await get(site + path, own);
    if (status !== 200) throw new Problem(400, refused(status, text));
    try { return JSON.parse(text); } catch { throw new Problem(400, "There is no Jira at this address."); }
  };
  // Obsidian follows a redirect and sends the token on to the new address. So Jira first says its own address, without a token.
  const { baseUrl, displayUrl } = await ask("/rest/api/3/serverInfo", plain);
  if (!baseUrl) throw new Problem(400, "There is no Jira at this address.");
  if (![baseUrl, displayUrl].some((one) => `${one}/`.startsWith(`${site}/`))) throw new Problem(400, refused(302));
  await ask("/rest/api/3/myself"); // without a known person, Jira gives an empty list and no error
  let next = "", pages = 0;
  do {
    const page = await ask(`/rest/api/3/search/jql?${new URLSearchParams({ jql, fields: ASKED, maxResults: PAGE, ...(next && { nextPageToken: next }) })}`);
    cards.push(...(page.issues || []).map((issue) => card(issue, site)));
    next = page.isLast ? "" : page.nextPageToken;
  } while (next && cards.length < MOST && ++pages < PAGES);
  return JSON.stringify({ cards: cards.slice(0, MOST), more: Boolean(next) || cards.length > MOST });
}
