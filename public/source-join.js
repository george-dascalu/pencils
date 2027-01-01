// A project can show the cards of its data sources beside its own (server/source-join.js). Each card keeps the rules, the people and
// the files of its own project or data source, and each view of cards has its own choice of the sources that it shows.
import { hasStatus, initialStatus } from "./workflow-model.js";
import { CARD_VIEWS } from "./card-fields.js";

export const configOf = (config, card) => config?.homes?.[card?.project] || config;
export const projectName = (config, id) => config?.homes?.[id]?.title || "";
// True for a card of another project or data source. Its order belongs there, so it has no place of its own here.
export const fromSource = (state, card) => Boolean(card?.project && state.project && card.project !== state.project.id);
// The own cards can be off only beside another data source: without one, no menu could turn them on again.
export const sourceOff = (project, id, view) => Boolean(project?.data_sources?.some((one) => one.id !== project.id) && project.data_sources.find((one) => one.id === id)?.off?.includes(view));

// The sources of a project after a switch in one view. The project itself is in the list only if its own cards are off in a view.
export function switchSource(project, id, view, on) {
  const list = project.data_sources || [];
  return (list.some((one) => one.id === id) ? list : [{ id }, ...list]).map((one) => {
    if (one.id !== id) return one;
    const { off = [], ...rest } = one, others = off.filter((name) => name !== view), next = on ? others : [...others, view];
    return { ...rest, ...(next.length && { off: next }) };
  }).filter((one) => one.id !== project.id || one.off);
}

// The choice in this form as a project keeps it. What the form does not show, and the views where a source is off, stay as they are in `old`.
export function sourceChoice(form, old = []) {
  const choice = new Map([...form.querySelectorAll("[data-source-choice]")].map((el) => [el.dataset.sourceChoice, el.type === "checkbox" ? el.checked : el.value]));
  const entry = (id, was) => ({ ...was, id, ...(typeof choice.get(id) === "string" && { show: choice.get(id) }) });
  return [...old.filter(({ id }) => !choice.has(id) || choice.get(id)).map((one) => entry(one.id, one)), ...[...choice].filter(([id, value]) => value && !old.some((one) => one.id === id)).map(([id]) => entry(id))];
}

// The rules of one view over several sources: each status, type, tag and field of them. The settings of the project itself say the rest.
export function joinedConfig(own, sources) {
  const homes = Object.fromEntries(sources.map(({ id, config }) => [id, config])), configs = Object.values(homes);
  if (!configs.length) return { ...own, homes };
  const unique = (lists) => [...new Set(lists.flatMap((list) => list || []))], first = (key) => Object.assign({}, ...configs.map((config) => config[key]).reverse());
  const fields = new Map(), tags = new Map(), statuses = unique(configs.map((config) => config.statuses));
  for (const field of configs.flatMap((config) => config.fields || [])) {
    const same = fields.get(field.id);
    if (!same) fields.set(field.id, { ...field });
    else if (same.type !== field.type) same.clash = true;
    else if (field.options) same.options = unique([same.options, field.options]);
  }
  for (const tag of configs.flatMap((config) => config.tags || [])) if (!tags.has(tag.name)) tags.set(tag.name, tag);
  return {
    ...own, homes, statuses,
    types: unique(configs.map((config) => config.types)),
    types_no_status: unique(configs.map((config) => config.types_no_status)).filter((type) => configs.every((config) => !config.types.includes(type) || !hasStatus(config, type))),
    // An open card is never shown as done.
    done: statuses.filter((status) => configs.every((config) => !config.statuses.includes(status) || config.done.includes(status))),
    initial_status: initialStatus(configs[0]),
    ...Object.fromEntries(["status_labels", "type_colors", "type_colors_dark", "type_icons", "priority_colors"].map((key) => [key, first(key)])),
    fields: [...fields.values()].filter((field) => !field.clash),
    tags: [...tags.values()],
  };
}

// Gives the page's state the cards and the rules of the open view. What a view does not show stays in the page:
// state.sources    each project and data source that has cards here, the open project first; null if it has only its own cards
// state.allTasks   the cards of all of them
// state.rules      the settings of the open project
// state.data_sources, state.tasks, state.config   those of the open view; data_sources is null in a view of only the project's own cards
// Boards, Documents, Overview and Settings are about the project itself.
export function installSources(state) {
  let tasks = state.tasks || [], own = state.config;
  const kept = new Map();
  // The same object while nothing changes, because a page reads these for each card that it draws.
  const memo = (name, keys, make) => {
    const old = kept.get(name);
    if (old && old.keys.length === keys.length && old.keys.every((key, i) => key === keys[i])) return old.value;
    const value = make();
    kept.set(name, { keys, value });
    return value;
  };
  const shown = () => {
    const { sources, project, view } = state;
    if (!sources || !project) return null;
    return memo("shown", [sources, project, CARD_VIEWS.includes(view) && view, own], () => {
      const list = sources.filter(({ id }) => id === project.id || CARD_VIEWS.includes(view)).filter(({ id }) => !sourceOff(project, id, view))
        .map((one) => (one.id === project.id ? { ...one, title: project.title, config: { ...own, title: project.title } } : one));
      return list.length === 1 && list[0].id === project.id ? null : list;
    });
  };
  const visible = () => {
    if (!state.sources || !state.project) return tasks;
    const list = shown(), ids = list ? list.map(({ id }) => id) : [state.project.id];
    return memo("tasks", [tasks, ids.join()], () => tasks.filter((task) => !task.project || ids.includes(task.project)));
  };
  const property = (get, set) => ({ configurable: true, enumerable: true, get, set });
  Object.defineProperties(state, {
    allTasks: property(() => tasks, (next) => { tasks = next; }),
    rules: property(() => own),
    // A view gives back the cards that it shows; the others stay.
    tasks: property(visible, (next) => { const old = new Set(visible()); tasks = old.size === tasks.length ? next : [...next, ...tasks.filter((task) => !old.has(task))]; }),
    data_sources: property(shown),
    config: property(() => { const list = shown(); return list ? memo("config", [own, list], () => joinedConfig(own, list)) : own; }, (next) => { own = next; }),
  });
  return state;
}

// The state as the card's own project has it, for code that reads the open project. For a card of a page without other cards,
// this is the state itself.
const homes = new WeakMap();
export function home(state, card) {
  const id = card?.project, source = () => state.sources?.find((one) => one.id === id);
  if (!source()) return state;
  if (!homes.has(state)) homes.set(state, new Map());
  const made = homes.get(state);
  if (made.has(id)) return made.get(id);
  // After a change to another project, these are those of that project, as with the state itself.
  const other = (key, value) => () => { const one = source(); return one && id !== state.project.id ? value(one) : state[key]; };
  const read = {
    sources: () => null,
    data_sources: () => null,
    config: () => { const one = source(); return !one ? state.config : id === state.project.id ? state.rules : one.config; },
    project: other("project", (one) => ({ ...state.project, ...one, data_sources: undefined, people: one.people.map((person) => person.id) })),
    organisation: other("organisation", (one) => ({ id: one.organisation, people: one.people, teams: [] })),
    tasks: () => (source() ? state.allTasks.filter((task) => task.project === id) : state.tasks),
  };
  made.set(id, new Proxy(state, {
    get: (target, key) => (Object.hasOwn(read, key) ? read[key]() : target[key]),
    set: (target, key, value) => {
      if (key === "tasks" && source()) target.allTasks = [...target.allTasks.filter((task) => task.project !== id), ...value];
      else target[key] = value;
      return true;
    },
  }));
  return made.get(id);
}
// The context of an editor of one card: its state, and the addresses of its files, are those of the card's own project.
export function cardContext(ctx, card) {
  const state = home(ctx.state, card);
  if (state === ctx.state) return ctx;
  return {
    ...ctx, state,
    route: (kind = "", id = "") => `/projects/${card.project}${kind && `/${kind}`}${id && `/${id}`}`,
    markdown: (text) => ctx.markdown(text, card.project),
  };
}
// What an empty view says, if it has data sources and no place for a new card.
export function noCards(state) {
  if (!state.data_sources || newCardProject(state)) return null;
  return state.data_sources.length ? ["No cards", "The data sources of this view have no cards for it."] : ["No data sources", "All data sources are off in this view. Use the Data sources button to show one."];
}
export const NO_NEW_CARDS = "The data sources of this view take no new cards. Show the cards of this project in it, or open another view.";
// The project that gets a new card of this view: the one that is named, or that of its parent, or else the one that the person
// filters by, or the open project, unless only another project has the status, the type or the person of the card.
// Without a place for a card, this is empty.
export function newCardProject(state, { project, parent, status, type, assignee } = {}) {
  const dataSources = (state.data_sources || []).filter((one) => one.write);
  const named = project || state.allTasks.find((task) => task.id === parent)?.project;
  if (named) return dataSources.some(({ id }) => id === named) ? named : "";
  const first = [...dataSources].sort((a, b) => (b.id === state.extraFilters?.project) - (a.id === state.extraFilters?.project));
  const takes = ({ config: { statuses, types }, people }) => (!status || statuses.includes(status)) && (!type || types.includes(type)) && (!assignee || people.some((person) => person.name === assignee));
  return (first.find(takes) || first[0])?.id || "";
}
