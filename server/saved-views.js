// A saved view is a project record that shows the cards of other projects, its data sources, and holds none (F0.24-59).
// The server and the plugin for Obsidian both send each request for a saved view through savedViewRequest.
import { Problem } from "./problem.js";
import { progress, schema } from "./model.js";
import { sourceAccess } from "./source-access.js";
import { membersForProject } from "./teams.js";
import { idPattern } from "./values.js";
import { outsideSources, publicSource, dataSourceID } from "./data-sources.js";
import { initialStatus } from "../public/workflow-model.js";

const SHOWS = ["open", "all"], MOST = 50;
const NO_PLACE = "A view shows the cards of other projects. Open one of these projects to do this.";
const unique = (lists) => [...new Set(lists.flat())];
const byKey = (list, key) => new Map([...list].reverse().map((item) => [item[key], item])); // the first one wins

// What the settings of a saved view can be.
export function savedView(value) {
  const dataSources = value?.data_sources, fail = (message) => { throw new Problem(400, message); };
  if (!Array.isArray(dataSources) || dataSources.length > MOST) fail(`A view has a list of up to ${MOST} data sources.`);
  if (dataSources.some((dataSource) => !idPattern.test(dataSource?.project || "") || !SHOWS.includes(dataSource.show ?? "open"))) fail("Each data source needs a project, and shows open cards or all cards.");
  const ids = dataSources.map((dataSource) => dataSource.project);
  if (new Set(ids).size !== ids.length) fail("A view has each data source one time.");
  const outside = value.outside ?? [];
  if (!Array.isArray(outside) || outside.length > MOST || !outside.every(dataSourceID) || new Set(outside).size !== outside.length) fail("Choose the data sources of this view again.");
  if (value.new_cards && !ids.includes(value.new_cards)) fail("New cards go to one of the data sources of this view.");
  return { data_sources: dataSources.map(({ project, show = "open" }) => ({ project, show })), new_cards: value.new_cards || ids[0] || null, ...(outside.length && { outside }) };
}
// The same from a file, which a person or another program can damage: what is wrong does not count, and nothing fails.
function stored(value) {
  const list = (items, good) => [...new Map((Array.isArray(items) ? items : []).filter(good).map((one) => [one.project || one, one])).values()].slice(0, MOST);
  const dataSources = list(value.data_sources, (dataSource) => typeof dataSource?.project === "string" && idPattern.test(dataSource.project)).map(({ project, show }) => ({ project, show: SHOWS.includes(show) ? show : "open" }));
  return savedView({ data_sources: dataSources, new_cards: dataSources.some((dataSource) => dataSource.project === value.new_cards) ? value.new_cards : null, outside: list(value.outside, dataSourceID) });
}
// A saved view keeps only the layouts that are off. Boards and documents belong to a project, so they are always off.
export const savedViewLayouts = (config) => schema({ views_off: unique([["board", "documents"], config?.views_off || []]) });
export function holdsCards(project) {
  if (project.saved_view) throw new Problem(400, NO_PLACE);
}

// The workflow, the types and the fields of all data sources together. homes: the schema and the title of each project, by its ID.
export function savedViewSchema(own, homes, newCards) {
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

// The data sources that this person can open, in the order of the saved view. A file can hold what the form refuses.
async function openSources({ store, auth, user }, value) {
  const dataSources = await Promise.all(value.data_sources.map(async ({ project, show }) => {
    try {
      const { data } = await store.read(store.file(project, "project"));
      if (data.saved_view || data.personal || !auth.allow(user, data.organisation) || !sourceAccess(user, data)) return null;
      return { id: project, show, data, write: auth.allow(user, data.organisation, true) };
    } catch { return null; }
  }));
  return dataSources.filter(Boolean);
}
// The data sources of a saved view that are not projects. They belong to its organisation, which the person can open.
async function outsideOf({ store }, record, { outside = [] }) {
  return outside.length ? outsideSources((await store.read(store.organisationFile(record.data.organisation))).data).filter((dataSource) => outside.includes(dataSource.id)) : [];
}
// The saved view that a person saves. A data source that they cannot open stays, unless they ask to take it out.
export async function chosenSources(ctx, input, current = null) {
  current &&= stored(current);
  const { drop_unavailable: drop, ...rest } = input || {}, value = savedView(rest), open = await openSources(ctx, value);
  const old = current && !drop ? current.data_sources.filter((dataSource) => !value.data_sources.some((one) => one.project === dataSource.project)) : [];
  const openOld = (await openSources(ctx, { data_sources: old })).map((dataSource) => dataSource.id), dataSources = [...value.data_sources];
  if (value.data_sources.some((dataSource) => !open.some((one) => one.id === dataSource.project) && !current?.data_sources.some((one) => one.project === dataSource.project)))
    throw new Problem(ctx.auth.enabled ? 403 : 400, "Choose projects that you can open. A view or a personal space cannot be a data source.");
  for (const dataSource of old) if (!openOld.includes(dataSource.project)) dataSources.splice(current.data_sources.indexOf(dataSource), 0, dataSource); // in its old place
  // Without a choice, new cards go where they went, also to a project that this person cannot see.
  const kept = !rest.new_cards && dataSources.some((dataSource) => dataSource.project === current?.new_cards) && current.new_cards;
  return savedView({ ...value, data_sources: dataSources, ...(kept && { new_cards: kept }) });
}
// The record of a saved view as this person can know it: without the projects that they cannot open.
export async function shownSavedView(ctx, project) {
  if (!project.saved_view) return project;
  const value = stored(project.saved_view), open = (await openSources(ctx, value)).map((dataSource) => dataSource.id);
  return { ...project, saved_view: { ...value, data_sources: value.data_sources.filter((dataSource) => open.includes(dataSource.project)), new_cards: open.includes(value.new_cards) ? value.new_cards : null } };
}

const card = ({ order, ...task }) => task; // the order of a card belongs to its project
const shows = (dataSource, config, task) => dataSource.show === "all" || (!task.archived && !config.done.includes(task.status));

async function savedViewSnapshot(ctx, record, value) {
  // The version is that of before the first read: a source can keep this answer waiting, and a change can come in that time.
  const { store, project: id } = ctx, started = store.version, file = store.file(id, "project");
  const outside = await outsideOf(ctx, record, value), issues = outside.length ? await ctx.dataSources.cards(outside, whoOf(ctx, record.data.organisation)) : [];
  const dataSources = await openSources(ctx, value), parts = await Promise.all(dataSources.map((dataSource) => store.snapshot(dataSource.id, { cards: true })));
  const homes = {}, seen = new Set(), tasks = [], warnings = [];
  const list = await Promise.all(dataSources.map(async ({ id: dataSource, show, write, data }, index) => {
    const { title, key, color, organisation } = data, config = homes[dataSource] = { ...schema(data.schema), title };
    warnings.push(...parts[index].warnings);
    return { id: dataSource, title, key, color, organisation, show, write, people: membersForProject(data, await store.getOrganisation(organisation)), config };
  }));
  for (const [index, dataSource] of list.entries()) for (const task of parts[index].tasks) {
    // A project that a person copied by hand has the same card IDs: a change would go to the first one.
    if (seen.has(task.id)) { warnings.push(`${dataSource.title} has a card with the ID of a card in another project: ${task.title}.`); continue; }
    seen.add(task.id);
    if (shows(dataSource, dataSource.config, task)) tasks.push(card(task));
  }
  const newCards = (list.find((dataSource) => dataSource.write && dataSource.id === value.new_cards) || list.find((dataSource) => dataSource.write))?.id || null;
  // The issues of Jira and the notes are in no project. Their own data source says which ones show and what a person can change.
  const sources = issues.map(({ data_source: { id: source, title, color }, config, cards }) => {
    homes[source] = config;
    tasks.push(...cards);
    return { id: source, title, key: "", color, organisation: record.data.organisation, show: "all", write: false, people: [] };
  });
  const ordered = Object.fromEntries([...list, ...sources].map((dataSource) => [dataSource.id, homes[dataSource.id]])), config = savedViewSchema(record.data.schema, ordered, newCards);
  return {
    version: Math.min(started, ...parts.map((part) => part.version)),
    project: { ...store.public(record, file), schema: config, saved_view: { data_sources: list.map(({ id: project, show }) => ({ project, show })), new_cards: newCards, outside: outside.map((dataSource) => dataSource.id) } },
    outside: outside.map((dataSource) => issues.find((one) => one.data_source.id === dataSource.id)?.data_source || publicSource(dataSource)), data_sources: [...list.map(({ config: _, ...dataSource }) => dataSource), ...sources], unavailable: value.data_sources.length - list.length, notes: Boolean(ctx.dataSources?.notes && ctx.user?.admin), // this person can add a list of notes
    tasks, taskAvailability: {}, boards: [], documents: [], warnings, progress: progress(tasks, config),
  };
}

async function savedViewDelta(ctx, record, value, since) {
  const { store, project } = ctx, dataSources = await openSources(ctx, value), outside = await outsideOf(ctx, record, value);
  if (outside.length && (await ctx.dataSources.newer(outside, since))) return { full: true, version: store.version };
  const parts = await Promise.all([project, ...dataSources.map((dataSource) => dataSource.id)].map((id) => store.delta(id, since, { summaries: true })));
  const version = Math.min(...parts.map((part) => part.version)), records = [];
  for (const [index, part] of parts.entries()) {
    const dataSource = dataSources[index - 1], config = dataSource && schema(dataSource.data.schema);
    for (const { kind, value: task } of part.records || []) {
      if (kind === "tasks" && shows(dataSource, config, task)) records.push({ kind, value: card(task) });
      else if (kind === "tasks" || kind === "project") return { full: true, version }; // it left this saved view, or the settings changed
    }
    if (part.full) return { full: true, version };
  }
  return { full: false, version, records };
}

// The person who asks, for a data source that is not a project.
export const whoOf = ({ auth, user }, organisation) => ({ by: auth.enabled ? user.username : null, admin: Boolean(user?.admin), write: auth.allow(user, organisation, true) });
// A card that is in no project: a change goes to its data source, and a question gives the steps of its workflow (F0.24-65).
export async function dataSourceRequest(ctx) {
  const { auth, user, method, project, parts, kind, id, json, dataSources } = ctx;
  if (!dataSourceID(project)) return false;
  const found = await dataSources.find(project), { organisation } = found;
  auth.require(user, organisation, method !== "GET");
  if (kind !== "tasks" || !id || parts.length > 5 || !["GET", "PATCH"].includes(method)) throw new Problem(404, "Endpoint not found.");
  const who = whoOf(ctx, organisation);
  Object.assign(ctx, { resource: "organisations", project: organisation }); // a save asks for the right again
  json(200, await (method === "GET" ? dataSources.steps(found.dataSource, id, who) : dataSources.edit(found, id, ctx.req.pencilsInput || {}, who, ctx.mutate)));
  return true;
}
// The right to make a card is that of the project that gets it, and not that of the saved view.
export const newCard = ({ method, kind, id }) => method === "POST" && kind === "tasks" && !id;
// The part of a saved view in a request for a project. True: the answer is sent. Else the request goes on: a new card goes to one
// of its data sources, with the access and the rules of that project. A card has one address, in its own project.
export async function savedViewRequest(ctx, record) {
  const { auth, user, method, parts, kind, url, json } = ctx, value = stored(record.data.saved_view);
  if (!kind && method === "GET") { json(200, await savedViewSnapshot(ctx, record, value)); return true; }
  if (kind === "delta" && method === "GET") { json(200, await savedViewDelta(ctx, record, value, Number(url.searchParams.get("since")))); return true; }
  if (kind === "events" && method === "GET") { json(200, await ctx.dataSources.events(await outsideOf(ctx, record, value), Object.fromEntries(url.searchParams))); return true; }
  if (!kind || ["audit", "trash"].includes(kind)) return false;
  if (!newCard(ctx)) throw new Problem(400, NO_PLACE);
  const dataSources = await openSources(ctx, value), { project } = ctx.req.pencilsInput || {};
  const chosen = dataSources.find((dataSource) => dataSource.id === (project || value.new_cards)) || (!project && dataSources.find((dataSource) => dataSource.write));
  if (!chosen) throw new Problem(400, project ? "This project is not a data source of this view." : "Choose a data source in the settings of this view first.");
  auth.require(user, chosen.data.organisation, true);
  ctx.project = parts[2] = chosen.id;
  return false;
}
// True if a change in a project shows in this saved view.
export async function savedViewFollows(ctx, record, project) {
  if (!record.data.saved_view) return false;
  const value = stored(record.data.saved_view);
  return Boolean(value.outside?.includes(project)) || (await openSources(ctx, { data_sources: value.data_sources.filter((dataSource) => dataSource.project === project) })).length > 0;
}
