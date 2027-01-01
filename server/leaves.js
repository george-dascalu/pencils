// A Leaf is a saved view: a project record that shows the cards of other projects, its Wells, and holds none (F0.24-59).
// The server and the plugin for Obsidian both send each request for a Leaf through leafRequest.
import { Problem } from "./problem.js";
import { progress, schema } from "./model.js";
import { sourceAccess } from "./source-access.js";
import { membersForProject } from "./teams.js";
import { idPattern } from "./values.js";
import { outsideWells, publicWell, wellID } from "./wells.js";
import { initialStatus } from "../public/workflow-model.js";

const SHOWS = ["open", "all"], MOST = 50;
const NO_PLACE = "A Leaf shows the cards of other projects. Open one of these projects to do this.";
const unique = (lists) => [...new Set(lists.flat())];
const byKey = (list, key) => new Map([...list].reverse().map((item) => [item[key], item])); // the first one wins

// What the settings of a Leaf can be.
export function leaf(value) {
  const wells = value?.wells, fail = (message) => { throw new Problem(400, message); };
  if (!Array.isArray(wells) || wells.length > MOST) fail(`A Leaf has a list of up to ${MOST} Wells.`);
  if (wells.some((well) => !idPattern.test(well?.project || "") || !SHOWS.includes(well.show ?? "open"))) fail("Each Well needs a project, and shows open cards or all cards.");
  const ids = wells.map((well) => well.project);
  if (new Set(ids).size !== ids.length) fail("A Leaf has each Well one time.");
  const outside = value.outside ?? [];
  if (!Array.isArray(outside) || outside.length > MOST || !outside.every(wellID) || new Set(outside).size !== outside.length) fail("Choose the Wells of this Leaf again.");
  if (value.new_cards && !ids.includes(value.new_cards)) fail("New cards go to one of the Wells of this Leaf.");
  return { wells: wells.map(({ project, show = "open" }) => ({ project, show })), new_cards: value.new_cards || ids[0] || null, ...(outside.length && { outside }) };
}
// The same from a file, which a person or another program can damage: what is wrong does not count, and nothing fails.
function stored(value) {
  const list = (items, good) => [...new Map((Array.isArray(items) ? items : []).filter(good).map((one) => [one.project || one, one])).values()].slice(0, MOST);
  const wells = list(value.wells, (well) => typeof well?.project === "string" && idPattern.test(well.project)).map(({ project, show }) => ({ project, show: SHOWS.includes(show) ? show : "open" }));
  return leaf({ wells, new_cards: wells.some((well) => well.project === value.new_cards) ? value.new_cards : null, outside: list(value.outside, wellID) });
}
// A Leaf keeps only the views that are off. Boards and documents belong to a project, so they are always off.
export const leafViews = (config) => schema({ views_off: unique([["board", "documents"], config?.views_off || []]) });
export function holdsCards(project) {
  if (project.leaf) throw new Problem(400, NO_PLACE);
}

// The workflow, the types and the fields of all Wells together. homes: the schema and the title of each project, by its ID.
export function leafSchema(own, homes, newCards) {
  const configs = Object.values(homes), target = homes[newCards] || configs[0];
  if (!target) return schema(own);
  const first = (key) => Object.assign({}, ...configs.map((config) => config[key]).reverse());
  const fields = new Map(), statuses = unique(configs.map((config) => config.statuses));
  for (const field of configs.flatMap((config) => config.fields)) {
    const same = fields.get(field.id);
    if (!same) fields.set(field.id, { ...field });
    else if (same.type !== field.type) same.clash = true;
    else if (field.options) same.options = unique([same.options, field.options]);
  }
  return {
    ...own,
    statuses,
    types: unique(configs.map((config) => config.types)),
    // An open card is never shown as done.
    done: statuses.filter((status) => configs.every((config) => !config.statuses.includes(status) || config.done.includes(status))),
    initial_status: initialStatus(target),
    create_off: target.create_off,
    ...Object.fromEntries(["status_labels", "type_colors", "type_colors_dark", "type_icons", "priority_colors"].map((key) => [key, first(key)])),
    off: (target.off || []).filter((field) => configs.every((config) => config.off?.includes(field))),
    fields: [...fields.values()].filter((field) => !field.clash),
    tags: [...byKey(configs.flatMap((config) => config.tags || []), "name").values()].reverse(),
    homes,
  };
}

// The Wells that this person can open, in the order of the Leaf. A file can hold what the form refuses.
async function openWells({ store, auth, user }, value) {
  const wells = await Promise.all(value.wells.map(async ({ project, show }) => {
    try {
      const { data } = await store.read(store.file(project, "project"));
      if (data.leaf || data.personal || !auth.allow(user, data.organisation) || !sourceAccess(user, data)) return null;
      return { id: project, show, data, write: auth.allow(user, data.organisation, true) };
    } catch { return null; }
  }));
  return wells.filter(Boolean);
}
// The Wells of a Leaf that are not projects. They belong to its organisation, which the person can open.
async function outsideOf({ store }, record, { outside = [] }) {
  return outside.length ? outsideWells((await store.read(store.organisationFile(record.data.organisation))).data).filter((well) => outside.includes(well.id)) : [];
}
// The Leaf that a person saves. A Well that they cannot open stays, unless they ask to take it out.
export async function chosenWells(ctx, input, current = null) {
  current &&= stored(current);
  const { drop_unavailable: drop, ...rest } = input || {}, value = leaf(rest), open = await openWells(ctx, value);
  const old = current && !drop ? current.wells.filter((well) => !value.wells.some((one) => one.project === well.project)) : [];
  const openOld = (await openWells(ctx, { wells: old })).map((well) => well.id), wells = [...value.wells];
  if (value.wells.some((well) => !open.some((one) => one.id === well.project) && !current?.wells.some((one) => one.project === well.project)))
    throw new Problem(ctx.auth.enabled ? 403 : 400, "Choose projects that you can open. A Leaf or a personal space cannot be a Well.");
  for (const well of old) if (!openOld.includes(well.project)) wells.splice(current.wells.indexOf(well), 0, well); // in its old place
  // Without a choice, new cards go where they went, also to a project that this person cannot see.
  const kept = !rest.new_cards && wells.some((well) => well.project === current?.new_cards) && current.new_cards;
  return leaf({ ...value, wells, ...(kept && { new_cards: kept }) });
}
// The record of a Leaf as this person can know it: without the projects that they cannot open.
export async function shownLeaf(ctx, project) {
  if (!project.leaf) return project;
  const value = stored(project.leaf), open = (await openWells(ctx, value)).map((well) => well.id);
  return { ...project, leaf: { ...value, wells: value.wells.filter((well) => open.includes(well.project)), new_cards: open.includes(value.new_cards) ? value.new_cards : null } };
}

const card = ({ order, ...task }) => task; // the order of a card belongs to its project
const shows = (well, config, task) => well.show === "all" || (!task.archived && !config.done.includes(task.status));

async function leafSnapshot(ctx, record, value) {
  // The version is that of before the first read: a source can keep this answer waiting, and a change can come in that time.
  const { store, project: id } = ctx, started = store.version, file = store.file(id, "project");
  const outside = await outsideOf(ctx, record, value), issues = outside.length ? await ctx.wells.cards(outside, whoOf(ctx, record.data.organisation)) : [];
  const wells = await openWells(ctx, value), parts = await Promise.all(wells.map((well) => store.snapshot(well.id, { cards: true })));
  const homes = {}, seen = new Set(), tasks = [], warnings = [];
  const list = await Promise.all(wells.map(async ({ id: well, show, write, data }, index) => {
    const { title, key, color, organisation } = data, config = homes[well] = { ...schema(data.schema), title };
    warnings.push(...parts[index].warnings);
    return { id: well, title, key, color, organisation, show, write, people: membersForProject(data, await store.getOrganisation(organisation)), config };
  }));
  for (const [index, well] of list.entries()) for (const task of parts[index].tasks) {
    // A project that a person copied by hand has the same card IDs: a change would go to the first one.
    if (seen.has(task.id)) { warnings.push(`${well.title} has a card with the ID of a card in another project: ${task.title}.`); continue; }
    seen.add(task.id);
    if (shows(well, well.config, task)) tasks.push(card(task));
  }
  const newCards = (list.find((well) => well.write && well.id === value.new_cards) || list.find((well) => well.write))?.id || null;
  // The issues of Jira and the notes are in no project. Their own Well says which ones show and what a person can change.
  const sources = issues.map(({ well: { id: source, title, color }, config, cards }) => {
    homes[source] = config;
    tasks.push(...cards);
    return { id: source, title, key: "", color, organisation: record.data.organisation, show: "all", write: false, people: [] };
  });
  const ordered = Object.fromEntries([...list, ...sources].map((well) => [well.id, homes[well.id]])), config = leafSchema(record.data.schema, ordered, newCards);
  return {
    version: Math.min(started, ...parts.map((part) => part.version)),
    project: { ...store.public(record, file), schema: config, leaf: { wells: list.map(({ id: project, show }) => ({ project, show })), new_cards: newCards, outside: outside.map((well) => well.id) } },
    outside: outside.map((well) => issues.find((one) => one.well.id === well.id)?.well || publicWell(well)), wells: [...list.map(({ config: _, ...well }) => well), ...sources], unavailable: value.wells.length - list.length, notes: Boolean(ctx.wells?.notes && ctx.user?.admin), // this person can add a list of notes
    tasks, taskAvailability: {}, boards: [], documents: [], warnings, progress: progress(tasks, config),
  };
}

async function leafDelta(ctx, record, value, since) {
  const { store, project } = ctx, wells = await openWells(ctx, value), outside = await outsideOf(ctx, record, value);
  if (outside.length && (await ctx.wells.newer(outside, since))) return { full: true, version: store.version };
  const parts = await Promise.all([project, ...wells.map((well) => well.id)].map((id) => store.delta(id, since, { summaries: true })));
  const version = Math.min(...parts.map((part) => part.version)), records = [];
  for (const [index, part] of parts.entries()) {
    const well = wells[index - 1], config = well && schema(well.data.schema);
    for (const { kind, value: task } of part.records || []) {
      if (kind === "tasks" && shows(well, config, task)) records.push({ kind, value: card(task) });
      else if (kind === "tasks" || kind === "project") return { full: true, version }; // it left this Leaf, or the settings changed
    }
    if (part.full) return { full: true, version };
  }
  return { full: false, version, records };
}

// The person who asks, for a Well that is not a project.
export const whoOf = ({ auth, user }, organisation) => ({ by: auth.enabled ? user.username : null, admin: Boolean(user?.admin), write: auth.allow(user, organisation, true) });
// A card that is in no project: a change goes to its Well, and a question gives the steps of its workflow (F0.24-65).
export async function wellRequest(ctx) {
  const { auth, user, method, project, parts, kind, id, json, wells } = ctx;
  if (!wellID(project)) return false;
  const found = await wells.find(project), { organisation } = found;
  auth.require(user, organisation, method !== "GET");
  if (kind !== "tasks" || !id || parts.length > 5 || !["GET", "PATCH"].includes(method)) throw new Problem(404, "Endpoint not found.");
  const who = whoOf(ctx, organisation);
  Object.assign(ctx, { resource: "organisations", project: organisation }); // a save asks for the right again
  json(200, await (method === "GET" ? wells.steps(found.well, id, who) : wells.edit(found, id, ctx.req.pencilsInput || {}, who, ctx.mutate)));
  return true;
}
// The right to make a card is that of the project that gets it, and not that of the Leaf.
export const newCard = ({ method, kind, id }) => method === "POST" && kind === "tasks" && !id;
// The part of a Leaf in a request for a project. True: the answer is sent. Else the request goes on: a new card goes to one
// of its Wells, with the access and the rules of that project. A card has one address, in its own project.
export async function leafRequest(ctx, record) {
  const { auth, user, method, parts, kind, url, json } = ctx, value = stored(record.data.leaf);
  if (!kind && method === "GET") { json(200, await leafSnapshot(ctx, record, value)); return true; }
  if (kind === "delta" && method === "GET") { json(200, await leafDelta(ctx, record, value, Number(url.searchParams.get("since")))); return true; }
  if (kind === "events" && method === "GET") { json(200, await ctx.wells.events(await outsideOf(ctx, record, value), Object.fromEntries(url.searchParams))); return true; }
  if (!kind || ["audit", "trash"].includes(kind)) return false;
  if (!newCard(ctx)) throw new Problem(400, NO_PLACE);
  const wells = await openWells(ctx, value), { project } = ctx.req.pencilsInput || {};
  const chosen = wells.find((well) => well.id === (project || value.new_cards)) || (!project && wells.find((well) => well.write));
  if (!chosen) throw new Problem(400, project ? "This project is not a Well of this Leaf." : "Choose a Well in the settings of this Leaf first.");
  auth.require(user, chosen.data.organisation, true);
  ctx.project = parts[2] = chosen.id;
  return false;
}
// True if a change in a project shows in this Leaf.
export async function leafFollows(ctx, record, project) {
  if (!record.data.leaf) return false;
  const value = stored(record.data.leaf);
  return Boolean(value.outside?.includes(project)) || (await openWells(ctx, { wells: value.wells.filter((well) => well.project === project) })).length > 0;
}
