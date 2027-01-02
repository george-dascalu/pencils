// A project can show the cards of other data sources beside its own (F0.24-59): those of other projects, and those of the
// calendars, the Jira queries and the lists of notes of its organisation. A card has one address, in its own project or data source.
// The server and the plugin for Obsidian both use this.
import { Problem } from "./problem.js";
import { schema } from "./model.js";
import { sourceAccess } from "./source-access.js";
import { membersForProject } from "./teams.js";
import { idPattern } from "./values.js";
import { outsideSources, publicSource, dataSourceID } from "./data-sources.js";
import { CARD_VIEWS } from "../public/card-fields.js";
import { isDone } from "../public/workflow-model.js";

const SHOWS = ["open", "all"], MOST = 50;

// What a person can save as the data sources of a project: [{ id, show, off }]. show: a project shows its open cards, or all of them.
// off: the views that do not show this data source. `own` is the ID of the project: its own cards are always there, so it has a
// place in the list only to be off in a view.
export function sourceList(value, own = null) {
  const fail = (message) => { throw new Problem(400, message); };
  if (!Array.isArray(value) || value.length > MOST + 1) fail(`A project has a list of up to ${MOST} data sources.`);
  const list = value.map((one) => {
    const { id, show = "open", off = [] } = one || {};
    if (typeof id !== "string" || !idPattern.test(id)) fail("Choose each data source of this project from the list.");
    if (!SHOWS.includes(show)) fail("A data source shows open cards or all cards.");
    if (!Array.isArray(off) || off.some((view) => !CARD_VIEWS.includes(view))) fail("A data source can be off only in the views that show cards.");
    return { id, ...(id !== own && !dataSourceID(id) && { show }), ...(off.length && { off: CARD_VIEWS.filter((view) => off.includes(view)) }) };
  });
  if (new Set(list.map(({ id }) => id)).size !== list.length) fail("A project has each data source one time.");
  return list.some(({ id }) => id !== own) ? list.filter((one) => one.id !== own || one.off) : [];
}
// The same from a file, which a person or another program can damage: what is wrong does not count, and nothing fails.
export function sourcesOf({ id: own, data_sources: value }) {
  const good = new Map();
  for (const one of Array.isArray(value) ? value : []) try {
    const [dataSource] = sourceList([{ id: one.id, show: SHOWS.includes(one.show) ? one.show : "open", off: Array.isArray(one.off) ? one.off.filter((view) => CARD_VIEWS.includes(view)) : [] }]);
    if (!good.has(dataSource.id)) good.set(dataSource.id, dataSource);
  } catch { /* it does not count */ }
  return sourceList([...good.values()].slice(0, MOST), own);
}

// The other projects of this list that this person can open, in its order. A file can hold what the form refuses.
async function openProjects({ store, auth, user }, list, own) {
  const open = await Promise.all(list.filter(({ id }) => id !== own && !dataSourceID(id)).map(async ({ id, show }) => {
    try {
      const { data } = await store.read(store.file(id, "project"));
      if (data.personal || !auth.allow(user, data.organisation) || !sourceAccess(user, data)) return null;
      return { id, show, data, write: auth.allow(user, data.organisation, true) };
    } catch { return null; }
  }));
  return open.filter(Boolean);
}
// The data sources of this list that are not projects. They belong to the organisation of the project, which the person can open.
async function outsideOf({ store }, organisation, list) {
  const ids = list.map(({ id }) => id).filter(dataSourceID);
  return ids.length ? outsideSources((await store.read(store.organisationFile(organisation))).data).filter(({ id }) => ids.includes(id)) : [];
}
// The list that a person saves. A project that they cannot open stays in its place, unless they ask to take it out.
/** @param {any} ctx @param {Record<string, any>} input @param {any} current */
export async function chosenSources(ctx, { data_sources: input, drop_unavailable: drop = false }, current = {}) {
  const own = current.id, value = sourceList(input), old = sourcesOf(current), open = (await openProjects(ctx, value, own)).map(({ id }) => id);
  if (value.some(({ id }) => id !== own && !dataSourceID(id) && !open.includes(id) && !old.some((one) => one.id === id)))
    throw new Problem(ctx.auth.enabled ? 403 : 400, "Choose projects that you can open. A personal space cannot be a data source.");
  const left = drop ? [] : old.filter(({ id }) => id !== own && !dataSourceID(id) && !value.some((one) => one.id === id)), openLeft = (await openProjects(ctx, left, own)).map(({ id }) => id);
  for (const dataSource of left) if (!openLeft.includes(dataSource.id)) value.splice(old.indexOf(dataSource), 0, dataSource);
  return sourceList(value, own);
}
// The record of a project as this person can know it: without the projects that they cannot open.
export async function shownSources(ctx, project) {
  if (!project.data_sources) return project;
  const list = sourcesOf(project), open = (await openProjects(ctx, list, project.id)).map(({ id }) => id), shown = list.filter(({ id }) => id === project.id || dataSourceID(id) || open.includes(id));
  return { ...project, data_sources: shown.length ? shown : undefined };
}

// The order of a card belongs to its project, so the page does not get it, and cannot send it back. guest: a card that is not the
// project's own. No note has it.
const card = ({ order: _, ...task }) => ({ ...task, guest: true });
const shows = ({ show }, config, task) => show === "all" || (!task.archived && !isDone(config, task));

// The snapshot of a project, with the cards of its data sources after its own. sources: each project or data source that gives
// cards, with its rules and its people; the project itself is the first one. outside: the data sources that are not projects.
export async function withSources(ctx, snapshot) {
  const { store, auth, user } = ctx, { project } = snapshot, list = sourcesOf(project);
  if (!list.length) return project.data_sources ? { ...snapshot, project: { ...project, data_sources: undefined } } : snapshot;
  const [others, outside] = await Promise.all([openProjects(ctx, list, project.id), outsideOf(ctx, project.organisation, list)]);
  const [issues, ...parts] = await Promise.all([outside.length ? ctx.dataSources.cards(outside, whoOf(ctx, project.organisation)) : [], ...others.map(({ id }) => store.snapshot(id, { cards: true }))]);
  const source = async ({ id, show, write, data }) => ({ id, title: data.title, key: data.key, color: data.color, organisation: data.organisation, show, write, people: membersForProject(data, await store.getOrganisation(data.organisation)), config: { ...schema(data.schema), title: data.title } });
  const sources = await Promise.all([{ id: project.id, show: "all", write: auth.allow(user, project.organisation, true), data: project }, ...others].map(source));
  const tasks = [...snapshot.tasks], seen = new Set(tasks.map(({ id }) => id)), warnings = [snapshot, ...parts].flatMap((part) => part.warnings);
  for (const [index, part] of parts.entries()) for (const task of part.tasks) {
    const from = sources[index + 1];
    // A project that a person copied by hand has the same card IDs: a change would go to the first one.
    if (seen.has(task.id)) { warnings.push(`${from.title} has a card with the ID of a card in another project: ${task.title}.`); continue; }
    seen.add(task.id);
    if (shows(from, from.config, task)) tasks.push(card(task));
  }
  // The issues of Jira and the notes are in no project. Their own data source says which ones show and what a person can change.
  for (const { data_source: { id, title, color }, config, cards } of issues) {
    sources.push({ id, title, key: "", color, organisation: project.organisation, show: "all", write: false, people: [], config: { ...config, title } });
    tasks.push(...cards.map(card));
  }
  return {
    ...snapshot,
    // That of before the first read: a source can keep this answer waiting, and a change can come in that time.
    version: Math.min(snapshot.version, ...parts.map((part) => part.version)),
    project: await shownSources(ctx, project), tasks, warnings, sources,
    outside: outside.map((dataSource) => issues.find((one) => one.data_source.id === dataSource.id)?.data_source || publicSource(dataSource)),
    unavailable: list.filter(({ id }) => id !== project.id && !dataSourceID(id)).length - others.length,
  };
}

// The changes in a project and in its data sources. "full" asks for the snapshot: a card left, or the rules changed.
export async function deltaWithSources(ctx, since, options) {
  const { store, project } = ctx, own = await store.delta(project, since, options), { data } = await store.read(store.file(project, "project")), list = sourcesOf(data);
  if (own.full || !list.length) return own;
  const [others, outside] = await Promise.all([openProjects(ctx, list, project), outsideOf(ctx, data.organisation, list)]), parts = await Promise.all(others.map(({ id }) => store.delta(id, since, { summaries: true })));
  const version = Math.min(own.version, ...parts.map((part) => part.version)), full = { full: true, version }, records = [...own.records];
  // A project that the person can no longer open: its cards leave the page.
  for (const { id } of list) if (id !== project && !dataSourceID(id) && !others.some((one) => one.id === id) && (await store.delta(id, since, { summaries: true })).records?.some(({ kind }) => kind === "project")) return full;
  if (records.some(({ kind }) => kind === "project") || (outside.length && (await ctx.dataSources.newer(outside, since)))) return full;
  for (const [index, part] of parts.entries()) {
    if (part.full) return full;
    for (const { kind, value: task } of part.records) {
      if (kind === "tasks" && shows(others[index], schema(others[index].data.schema), task)) records.push({ kind, value: card(task) });
      else if (kind === "tasks" || kind === "project") return full;
    }
  }
  return { full: false, version, records };
}
// The events of the calendars of a project.
export async function sourceEvents(ctx, query) {
  const { data } = await ctx.store.read(ctx.store.file(ctx.project, "project"));
  return ctx.dataSources.events(await outsideOf(ctx, data.organisation, sourcesOf(data)), query);
}
// A new card can go to another project that this one shows, if the request names it. Then it needs the rights of that project.
export async function newCardHome(ctx, { data }) {
  const { method, kind, id, project } = ctx, { project: chosen } = ctx.req.pencilsInput || {}, list = sourcesOf(data);
  if (method !== "POST" || kind !== "tasks" || id || !chosen || chosen === project || !list.length) return null;
  const home = (await openProjects(ctx, list, project)).find((one) => one.id === chosen);
  if (!home) throw new Problem(400, "This project is not a data source of the open project.");
  return home;
}
// True if a change in `id`, a project or another data source, shows in this project.
export async function followsSource(ctx, { data }, id) {
  const list = sourcesOf(data).filter((one) => one.id === id);
  return list.length > 0 && (dataSourceID(id) || (await openProjects(ctx, list, data.id)).length > 0);
}

// The person who asks, for a data source that is not a project.
export const whoOf = ({ auth, user }, organisation) => ({ by: auth.enabled ? user.username : null, admin: Boolean(user?.admin), write: auth.allow(user, organisation, true) });
// A card that is in no project: a change goes to its data source, and a question gives the steps of its workflow (F0.24-65).
export async function dataSourceRequest(ctx) {
  const { auth, user, method, project, parts, kind, id, json, dataSources } = ctx;
  if (!dataSourceID(project)) return false;
  const found = await dataSources.find(project), { organisation } = found;
  auth.require(user, organisation, method !== "GET");
  if (kind !== "tasks" || !id || parts.length > 5 || !["GET", "PATCH"].includes(method)) throw new Problem(404, "Pencils cannot find this endpoint.");
  const who = whoOf(ctx, organisation);
  Object.assign(ctx, { resource: "organisations", project: organisation }); // a save asks for the right again
  json(200, await (method === "GET" ? dataSources.steps(found.dataSource, id, who) : dataSources.edit(found, id, ctx.req.pencilsInput || {}, who, ctx.mutate)));
  return true;
}
