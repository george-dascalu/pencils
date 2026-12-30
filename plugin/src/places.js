// The projects, each with its organisation and the places that the panel shows.
import { VIEWS, nameOf } from "./views.js";
import { viewOn } from "../../public/card-fields.js";

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true });

// The folders of a document, from the top one. A file can hold a cycle, because a person can edit it.
function trail(folders, id) {
  const found = [];
  for (let one; (one = folders.find((folder) => folder.id === id)) && !found.includes(one); id = one.parent) found.unshift(one);
  return found.map(({ id, title }) => ({ id, title }));
}

// known: path of a board -> [time, size, id, title]. A board can be megabytes, and the panel needs only its name.
export async function places(store, vault, known) {
  const root = store.root.slice(1), inside = (path) => vault.getAbstractFileByPath(`${root}/${path}`)?.children;
  // The store asks for both folders. It does not make them here, because it is read-only.
  if (!inside("Projects") || !inside("Organisations")) return [];
  const { organisations } = await store.listOrganisations(), seen = new Set();
  const board = async (project, file) => {
    seen.add(file.path);
    let one = known.get(file.path);
    if (one?.[0] !== file.stat.mtime || one[1] !== file.stat.size) {
      try { // as the list of the store does
        const { data } = await store.read(`/${file.path}`);
        if (data.project !== project) return null;
        store.validateBoard(data);
        one = [file.stat.mtime, file.stat.size, data.id, data.title];
      } catch { return null; }
      known.set(file.path, one);
    }
    return { view: "board", board: one[2], title: one[3] };
  };
  const projects = (await store.list()).projects.filter(({ archived }) => !archived);
  const all = await Promise.all(projects.map(async ({ id, title, schema, personal, organisation, document_folders: folders = [] }) => {
    const files = !personal && viewOn(schema, "board") ? (inside(`Projects/${id}/boards`) || []).filter(({ path }) => path.endsWith(".canvas")).sort((a, b) => (a.path < b.path ? -1 : 1)) : [];
    const documents = viewOn(schema, "documents") ? (await store.children(id, "documents")).items.sort(byTitle) : [];
    const list = [ // a personal space holds documents only
      ...(personal ? [] : [{ view: "overview", title: "Overview" }, ...Object.keys(VIEWS).filter((view) => viewOn(schema, view)).map((view) => ({ view, title: nameOf(view) }))]),
      ...(await Promise.all(files.map((file) => board(id, file)))).filter(Boolean),
      ...documents.map((document) => ({ view: "documents", document: document.id, title: document.title, folder: trail(folders, document.folder) })),
    ];
    return { id, title, organisation: { id: organisation, title: organisations.find((one) => one.id === organisation).title }, places: list.map((one) => ({ project: id, projectTitle: title, ...one })) };
  }));
  for (const path of known.keys()) if (!seen.has(path)) known.delete(path);
  return all;
}
