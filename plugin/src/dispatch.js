// Answers the calls of the page with the route modules of the server, in this process.
import { attachmentsRoutes } from "../../server/http/routes/attachments.js";
import { boardsRoutes } from "../../server/http/routes/boards.js";
import { documentsRoutes } from "../../server/http/routes/documents.js";
import { importsRoutes } from "../../server/http/routes/imports.js";
import { projectsRoutes } from "../../server/http/routes/projects.js";
import { recordsRoutes } from "../../server/http/routes/records.js";
import { version } from "../../package.json";
import { workspaceRoutes } from "../../server/http/routes/workspace.js";

const IN_PROJECT = { tasks: recordsRoutes, documents: documentsRoutes, notes: documentsRoutes, attachments: attachmentsRoutes, delta: importsRoutes, trash: projectsRoutes };
const OUTSIDE = { projects: projectsRoutes, organisations: workspaceRoutes, overview: workspaceRoutes, history: workspaceRoutes, changes: workspaceRoutes };
// One person uses this device, so each question about access gets a yes.
const user = { username: "device", name: "", admin: true };
const auth = { enabled: false, user: async () => user, allow: () => true, require() {}, admin() {} };
// What a tab asks for at its start and Obsidian has itself: its bookmarks, its hotkeys, its search, its recent files.
const OBSIDIAN = {
  "/api/session": { required: false, automatic: true, user }, "/api/health": { ok: true, version }, "/api/bookmarks": { bookmarks: [] }, "/api/bar": { items: [] },
  "/api/hotkeys": { items: [] }, "/api/search-items": { bookmarks: [], commands: [], hidden: [] }, "/api/home": { panels: [] }, "/api/visits": { recent: [], visited: [] },
};

export async function dispatch(store, { method = "GET", url: address, body }) {
  const url = new URL(address, "http://pencils"), parts = url.pathname.split("/").filter(Boolean), [, resource, project, kind, id] = parts;
  let answer = { status: 404, type: "application/json", body: JSON.stringify({ error: "Endpoint not found." }) };
  const json = (status, data) => { answer = { status, type: "application/json", body: JSON.stringify(data) }; };
  if (Object.hasOwn(OBSIDIAN, url.pathname) && (method === "GET" || resource === "visits")) { json(200, OBSIDIAN[url.pathname]); return answer; }
  const routes = resource === "projects" && kind ? (kind === "boards" ? (parts.length > 5 ? boardsRoutes : recordsRoutes) : IN_PROJECT[kind]) : OUTSIDE[resource];
  if (!routes) return answer;
  try {
    await routes({
      store, auth, user, url, method, parts, resource, project, kind, id, json, rooms: new Map(), headers: {}, write: method !== "GET",
      req: { headers: {}, pencilsInput: body ? JSON.parse(body) : {} },
      bytes: (data, type) => { answer = { status: 200, type, body: data }; },
      mutate: (work) => store.mutate(work, { user: user.name || "This device" }),
    });
  } catch (error) {
    json(error.status || 500, { error: error.message });
    if (!error.status) console.error(error);
  }
  return answer;
}
