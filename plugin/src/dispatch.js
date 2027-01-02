// Answers the calls of the page with the route modules of the server, in this process.
import { attachmentsRoutes } from "../../server/http/routes/attachments.js";
import { boardsRoutes } from "../../server/http/routes/boards.js";
import { documentsRoutes } from "../../server/http/routes/documents.js";
import { importsRoutes } from "../../server/http/routes/imports.js";
import { projectsRoutes } from "../../server/http/routes/projects.js";
import { recordsRoutes } from "../../server/http/routes/records.js";
import { newCardHome, dataSourceRequest } from "../../server/source-join.js";
import { version } from "../../package.json";
import { BODIES, BODY } from "../../server/http/bodies.js";
import { workspaceRoutes } from "../../server/http/routes/workspace.js";

const IN_PROJECT = { tasks: recordsRoutes, documents: documentsRoutes, notes: documentsRoutes, attachments: attachmentsRoutes, sketches: attachmentsRoutes, delta: importsRoutes, trash: projectsRoutes, events: projectsRoutes };
const OUTSIDE = { projects: projectsRoutes, "project-key": projectsRoutes, organisations: workspaceRoutes, overview: workspaceRoutes, history: workspaceRoutes, changes: workspaceRoutes };
// One person uses this device, so each question about access gets a yes.
const auth = { enabled: false, allow: () => true, require() {}, admin() {} };
// What a tab asks for at its start and Obsidian has itself: its bookmarks, its hotkeys, its search, its recent files.
const OBSIDIAN = {
  "/api/session": { required: false, automatic: true }, "/api/health": { ok: true, version }, "/api/bookmarks": { bookmarks: [] }, "/api/bar": { items: [] },
  "/api/hotkeys": { items: [] }, "/api/search-items": { bookmarks: [], commands: [], hidden: [] }, "/api/home": { panels: [] }, "/api/visits": { recent: [], visited: [] },
};

// The checks that the server makes of a body, with its words. The schemas use only these rules.
function parse(kind, body) {
  const { schema, bytes } = BODIES[kind === "sketches" ? "attachments" : kind] || BODY, bad = (status, message) => { throw Object.assign(new Error(message), { status }); };
  if (body && new TextEncoder().encode(body).length > bytes) bad(413, "Request body is too large");
  const input = body ? JSON.parse(body) : {}, of = (value) => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value);
  if (of(input) !== "object") bad(400, "The request is not correct: body must be object");
  for (const [name, { type, enum: values, minLength = 0, maxLength = Infinity }] of Object.entries(schema.properties || {})) {
    if (!Object.hasOwn(input, name)) continue;
    const value = input[name], wrong = (text) => bad(400, `The request is not correct: body/${name} must ${text}`);
    if (type && ![type].flat().includes(of(value))) wrong(`be ${[type].flat().join(",")}`);
    if (values && !values.includes(value)) wrong("be equal to one of the allowed values");
    const characters = typeof value === "string" ? [...value].length : minLength;
    if (characters < minLength) wrong(`NOT have fewer than ${minLength} characters`);
    if (characters > maxLength) wrong(`NOT have more than ${maxLength} characters`);
  }
  return input;
}

// person: the name of the device, which a comment and a change of a board show.
export async function dispatch(store, { method = "GET", url: address, body }, person = "This device") {
  const user = { username: person, name: person, admin: true };
  const url = new URL(address, "http://pencils"), parts = url.pathname.split("/").filter(Boolean), [, resource, project, kind, id] = parts;
  let answer = { status: 404, type: "application/json", body: JSON.stringify({ error: "Pencils cannot find this endpoint." }) };
  const json = (status, data) => { answer = { status, type: "application/json", body: JSON.stringify(data) }; };
  if (Object.hasOwn(OBSIDIAN, url.pathname) && (method === "GET" || resource === "visits")) { json(200, { ...OBSIDIAN[url.pathname], ...(resource === "session" && { user }) }); return answer; }
  const routes = resource === "projects" && kind ? (kind === "boards" ? (parts.length > 5 ? boardsRoutes : recordsRoutes) : IN_PROJECT[kind]) : OUTSIDE[resource];
  if (!routes) return answer;
  try {
    await store.init(); // after a stop, the repair comes before the first read; the server does this at its start
    const ctx = {
      store, dataSources: store.dataSources, auth: { ...auth, user: async () => user }, user, url, method, parts, resource, project, kind, id, json, rooms: new Map(), headers: {}, write: method !== "GET",
      req: { headers: { "x-pencils-name": encodeURIComponent(person) }, pencilsInput: method === "GET" ? {} : parse(resource === "projects" ? kind : null, body) },
      bytes: (data, type) => { answer = { status: 200, type, body: data }; },
      mutate: (work) => store.mutate(work, { user: person }),
    };
    if (resource === "projects" && (await dataSourceRequest(ctx))) return answer;
    const home = resource === "projects" && project ? await newCardHome(ctx, await store.read(store.file(project, "project"))) : null;
    if (home) ctx.project = parts[2] = home.id;
    await routes(ctx);
  } catch (error) {
    json(error.status || 500, { error: error.message });
    if (!error.status) console.error(error);
  }
  return answer;
}
