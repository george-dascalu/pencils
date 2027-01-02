import { Problem } from "../../problem.js";
import { input, displayName } from "../helpers.js";
import type { RequestContext, Input } from "../contracts.js";

export async function recordsRoutes(ctx: RequestContext): Promise<unknown> {
  const {
    store,
    auth,
    req,
    method,
    parts,
    project,
    kind,
    id,
    user,
    json,
    mutate,
  } = ctx;
  if (
    kind === "tasks" &&
    id &&
    parts.length === 6 &&
    parts[5] === "restore" &&
    method === "POST"
  ) {
    const result = await mutate(() => store.restoreTask(project, id));
    return json(200, result);
  }
  if (kind === "tasks" && id && parts.length === 6 && parts[5] === "log" && method === "POST") {
    const change = await input(req);
    return json(200, await mutate(() => store.logTask(project, id, change)));
  }
  if (
    parts.length === 4 &&
    method === "POST" &&
    ["tasks", "boards"].includes(kind)
  ) {
    const data = await input(req);
    const created: Input = await mutate(() =>
      kind === "tasks"
        ? store.createTask(project, data, { assign: true })
        : store.createBoard(project, data),
    );
    return json(201, created);
  }
  if (parts.length === 5 && ["tasks", "boards"].includes(kind)) {
    if (method === "GET") {
      const file = store.file(project, kind, id);
      const record = store.public(await store.read(file), file);
      return json(200, kind === "tasks" ? await store.taskOf(project, record) : record);
    }
    const data = await input(req);
    if (method === "PATCH") {
      const after: Input = await mutate(() =>
        kind === "tasks"
          ? store.updateTask(project, id, data)
          : store.updateBoard(
              project,
              id,
              data,
              !auth.enabled ? displayName(req) : user.name || user.username,
            ),
      );
      return json(200, after);
    }
    if (method === "DELETE") {
      const result = await mutate(() =>
        kind === "tasks"
          ? store.deleteTask(project, id, data.revision)
          : store.removeRecord(project, kind, id, data.revision),
      );
      return json(200, result);
    }
  }
  throw new Problem(404, "Pencils cannot find this endpoint.");
}
