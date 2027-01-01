// A saved view (server/saved-views.js) shows the cards of several projects, its data sources. Each card keeps the rules, the people and
// the files of its own project.
export const configOf = (config, card) => config?.homes?.[card?.project] || config;
export const projectName = (config, id) => config?.homes?.[id]?.title || "";

// The state as the card's own project has it, for code that reads the open project. For a card of the open project,
// this is the state itself.
const homes = new WeakMap();
export function home(state, card) {
  const id = card?.project, dataSource = () => state.data_sources?.find((one) => one.id === id);
  if (!dataSource()) return state;
  if (!homes.has(state)) homes.set(state, new Map());
  const made = homes.get(state);
  if (!made.has(id)) made.set(id, Object.create(state, {
    data_sources: { value: null },
    config: { get: () => configOf(state.config, { project: id }) },
    // After a change to another project, these are those of that project, as with the state itself.
    project: { get: () => (dataSource() ? { ...state.project, ...dataSource(), saved_view: undefined, people: dataSource().people.map((person) => person.id) } : state.project) },
    organisation: { get: () => (dataSource() ? { id: dataSource().organisation, people: dataSource().people, teams: [] } : state.organisation) },
    tasks: {
      get: () => state.tasks.filter((task) => task.project === id),
      set: (own) => { state.tasks = [...state.tasks.filter((task) => task.project !== id), ...own]; },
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
// What an empty view says. A saved view without a place for a new card names what the person can do.
export function noCards(state) {
  if (!state.data_sources || newCardProject(state)) return null;
  if (state.data_sources.length || state.outside?.length) return ["No cards", "The projects of this view have no cards for it."];
  return ["This view has no data source", "Choose its projects in Settings → Data sources."];
}
// The project that gets a new card of this saved view: the one that is named, or that of its parent, or else the one that the
// person filters by or the one in the settings, unless only another project has the status, the type or the person of the card.
// Without a place for a card, this is empty.
export function newCardProject(state, { project, parent, status, type, assignee } = {}) {
  const dataSources = (state.data_sources || []).filter((dataSource) => dataSource.write).map((dataSource) => dataSource.id), { new_cards } = state.project?.saved_view || {};
  const named = project || state.tasks.find((task) => task.id === parent)?.project;
  if (named) return dataSources.includes(named) ? named : "";
  const rank = (id) => (id === state.extraFilters?.project) * 2 + (id === new_cards), first = [...dataSources].sort((a, b) => rank(b) - rank(a));
  const takes = (id) => {
    const { statuses, types } = state.config.homes[id], { people } = state.data_sources.find((dataSource) => dataSource.id === id);
    return (!status || statuses.includes(status)) && (!type || types.includes(type)) && (!assignee || people.some((person) => person.name === assignee));
  };
  return first.find(takes) || first[0] || "";
}
