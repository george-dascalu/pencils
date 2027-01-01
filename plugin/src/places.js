// The projects, each with its organisation and the places that the panel shows.
import { VIEWS, nameOf, samePlace } from "./views.js";
import { fieldOn, viewOn } from "../../public/card-fields.js";
import { schema as rules } from "../../server/model.js";

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true });

// The folders of a document, from the top one. A file can hold a cycle, because a person can edit it.
function trail(folders, id) {
  const found = [];
  for (let one; (one = folders.find((folder) => folder.id === id)) && !found.includes(one); id = one.parent) found.unshift(one);
  return found.map(({ id, title }) => ({ id, title }));
}

// A place that the panel shows, or the settings of a project, which its menu opens.
export function placeAt(projects, { project, view, board, document }) {
  const one = projects.find(({ id }) => id === project);
  if (one && view === "settings") return { project, projectTitle: one.title, view, title: "Settings" };
  return one?.places.find((place) => samePlace(place, { project, view, board, document }));
}

export async function places(store, vault) {
  const root = store.root.slice(1), inside = (path) => vault.getAbstractFileByPath(`${root}/${path}`)?.children;
  // The store asks for both folders. It does not make them here, because it is read-only.
  if (!inside("Projects") || !inside("Organisations")) return [];
  const { organisations } = await store.listOrganisations();
  const projects = (await store.list()).projects.filter(({ archived }) => !archived);
  const all = await Promise.all(projects.map(async ({ id, key, title, schema, personal, organisation, document_folders: folders = [] }) => {
    const boards = !personal && viewOn(schema, "board") ? (await store.children(id, "boards", { summaries: true })).items : [];
    const documents = viewOn(schema, "documents") ? (await store.children(id, "documents")).items.sort(byTitle) : [];
    const list = [ // a personal space holds documents only
      ...(personal ? [] : [{ view: "overview", title: "Overview" }, ...Object.keys(VIEWS).filter((view) => viewOn(schema, view)).map((view) => ({ view, title: nameOf(view) }))]),
      ...boards.map((board) => ({ view: "board", board: board.id, title: board.title })),
      ...documents.map((document) => ({ view: "documents", document: document.id, title: document.title, folder: trail(folders, document.folder) })),
    ];
    return { id, key, title, done: rules(schema).done, noStatus: schema?.types_no_status, due: fieldOn(schema, "due"), folders: viewOn(schema, "documents") ? folders.map((one) => trail(folders, one.id)) : [], organisation: { id: organisation, title: organisations.find((one) => one.id === organisation).title }, places: list.map((one) => ({ project: id, projectTitle: title, ...one })) };
  }));
  for (const [kept, at] of [[store.cache, (file) => file.slice(1)], [store.summaries, (file) => file.slice(1)], [store.known, (address) => `${root}/${store.placeOf(address)}`]])
    for (const file of kept.keys()) if (!vault.getAbstractFileByPath(at(file))) kept.delete(file); // the index forgets a deleted file
  return all;
}
