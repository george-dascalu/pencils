import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Problem } from "../../problem.js";
import { sourceAccess } from "../../source-access.js";
import { followsSource, shownSources, whoOf } from "../../source-join.js";
import { BACKUP_BYTES } from "../../../public/backup-limits.js";
import { input } from "../helpers.js";
import type { RequestContext, Input } from "../contracts.js";

export async function workspaceRoutes(ctx: RequestContext): Promise<unknown> {
  const {
    store,
    auth,
    index,
    diagnostics,
    req,
    res,
    url,
    method,
    write,
    parts,
    resource,
    project,
    kind,
    id,
    user,
    headers,
    json,
    bytes,
    mutate,
  } = ctx;
  if (resource === "accounts") {
    auth.admin(user);
    if (method === "GET")
      return json(200, {
        accounts: (await auth.accounts()).map((u: Input) => auth.public(u)),
      });
    if (method === "POST") {
      const data = await input(req);
      return json(200, await mutate(() => auth.save(data)));
    }
  }
  if (resource === "diagnostics") {
    auth.admin(user);
    if (method === "GET")
      return json(200, {
        ...diagnostics.report(),
        index: index.lastRebuild,
        journal_conflicts: await store.issues(),
        limits: {
          backup_archive_mb: 220,
          backup_expanded_mb: 200,
          source_records: 10000,
        },
      });
    if (method === "POST") {
      await input(req);
      return json(200, await mutate(() => index.rebuild()));
    }
  }
  if (resource === "search" && method === "GET") {
    const projects = (await store.list()).projects.filter(
      (p: Input) => auth.allow(user, p.organisation) && sourceAccess(user, p),
    );
    const byId = new Map<string, Input>(projects.map((p: Input) => [p.id, p]));
    const found = await index.search(projects, url.searchParams.get("q") || "");
    return json(200, {
      results: found.results.map((r: Input) => {
        const p = byId.get(r.project) as Input;
        return { ...r, project_title: p.title, organisation: p.organisation };
      }),
      suggestion: found.suggestion,
    });
  }
  if (resource === "changes" && method === "GET")
    return json(200, { version: store.version });
  if (resource === "events" && method === "GET") {
    const subscription = url.searchParams.get("project");
    if (subscription) {
      const p = (await store.read(store.file(subscription, "project"))).data;
      auth.require(user, p.organisation);
      if (!sourceAccess(user, p))
        throw new Problem(403, "This is a private source project.");
    }
    res.writeHead(200, {
      ...headers,
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    });
    // Without a project (Home) the stream carries the changes of the projects this person can
    // open, and the workspace's own (F0.23-71). The heartbeat keeps the person's access current.
    let current = user;
    const opens = async (id: string) => {
      try {
        const p = (await store.read(store.file(id, "project"))).data;
        return auth.allow(current, p.organisation) && !!sourceAccess(current, p);
      } catch {
        return false;
      }
    };
    const follows = async (id: string) => {
      try {
        return await followsSource({ ...ctx, user: current }, await store.read(store.file(subscription, "project")), id);
      } catch {
        return false;
      }
    };
    const changed = async (version: number, change: { project?: string } = {}) => {
      // A project follows its data sources.
      if (subscription && change.project && change.project !== subscription && !(await follows(change.project)))
        return;
      if (!subscription && change.project && !(await opens(change.project)))
        return;
      if (res.writableEnded) return;
      res.write(
        `data: ${JSON.stringify({ version, project: (change.project && subscription) || change.project || null })}\n\n`,
      );
    };
    changed(store.version);
    store.events.on("change", changed);
    const heartbeat = setInterval(async () => {
      const active = await auth.user(req);
      if (!active) {
        res.end();
        return;
      }
      current = active;
      if (subscription) {
        try {
          const p = (await store.read(store.file(subscription, "project")))
            .data;
          if (!auth.allow(active, p.organisation) || !sourceAccess(active, p)) {
            res.end();
            return;
          }
        } catch {
          res.end();
          return;
        }
      }
      res.write(": heartbeat\n\n");
    }, 25000);
    heartbeat.unref();
    req.on("close", () => {
      clearInterval(heartbeat);
      store.events.off("change", changed);
    });
    return;
  }
  if (resource === "overview" && method === "GET")
    return json(
      200,
      await store.overview(
        (p: Input) => auth.allow(user, p.organisation) && sourceAccess(user, p),
      ),
    );
  if (resource === "history") {
    const data = write
        ? await input(req)
        : Object.fromEntries(url.searchParams),
      file = store.resolveFile(data.file),
      record = await store.read(file);
    const organisation =
      record.data.kind === "organisation"
        ? record.data.id
        : record.data.kind === "project"
          ? record.data.organisation
          : (await store.read(store.file(record.data.project, "project"))).data
              .organisation;
    auth.require(user, organisation, write);
    if (record.data.kind !== "organisation") {
      const accessProject =
        record.data.kind === "project"
          ? record.data
          : (await store.read(store.file(record.data.project, "project"))).data;
      if (!sourceAccess(user, accessProject))
        throw new Problem(403, "This project has private source data.");
    }
    // An earlier version can name a project that this person cannot open.
    const shown = (saved: Input) => (record.data.kind === "project" ? shownSources(ctx, saved) : saved);
    if (method === "GET") {
      if (!data.version) return json(200, await store.historyPage(data.file, { cursor: url.searchParams.get("cursor") || "", limit: url.searchParams.get("limit") }));
      const old = await store.historyVersion(data.file, data.version);
      return json(200, { ...old, data: await shown(old.data) });
    }
    if (method === "POST") {
      if (record.data.kind === "project") {
        const previous = await store.historyVersion(data.file, data.version);
        if (previous) auth.require(user, previous.data.organisation, true);
      }
      return json(
        200,
        await shown(await mutate(() =>
          store.restoreVersion(data.file, data.version, data.revision),
        )),
      );
    }
  }
  if (resource === "backups") {
    auth.admin(user);
    if (method === "POST" && project === "upload") {
      const folder = path.join(store.root, ".uploads");
      await store.safe(folder);
      await fs.mkdir(folder, { recursive: true });
      const file = path.join(folder, `${randomUUID()}.zip`);
      const handle = await fs.open(file, "wx", 0o600);
      try {
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > BACKUP_BYTES)
            throw new Problem(413, "Upload a backup ZIP up to 220 MB.");
          await handle.writeFile(chunk);
        }
        await handle.close();
        const data = await fs.readFile(file);
        return json(201, await mutate(() => store.importBackupBytes(data)));
      } finally {
        await handle.close();
        await fs.rm(file, { force: true });
      }
    }
    if (method === "POST" && kind === "verify")
      return json(200, await store.verifyBackup(project));
    if (method === "POST" && project === "import") {
      const data = await input(req);
      return json(201, await mutate(() => store.importBackup(data)));
    }
    if (method === "GET" && project)
      return bytes(await store.backupBytes(project), "application/zip", {
        "Content-Disposition": `attachment; filename="pencils-${project}.zip"`,
      });
    if (method === "GET") return json(200, { backups: await store.backups() });
    if (method === "POST") {
      await input(req);
      return json(
        201,
        await mutate(() =>
          project ? store.restoreBackup(project) : store.createBackup(),
        ),
      );
    }
  }
  if (resource === "trash") {
    auth.admin(user);
    // Administrators manage the trash, except what came from someone else's personal space.
    const items = [];
    for (const item of await store.trash()) {
      const organisation =
        item.kind === "project"
          ? item.organisation
          : (await store.read(store.file(item.project, "project")).catch(() => null))?.data.organisation;
      if (auth.allow(user, organisation)) items.push(item);
    }
    if (method === "GET") return json(200, { items });
    if (method === "POST") {
      const data = await input(req);
      if (!items.some((item: Input) => item.key === data.key))
        throw new Problem(403, "You do not have access to this item.");
      return json(200, await mutate(() => store.restoreTrash(data.key)));
    }
  }
  // The signed-in account's personal space, made on first use.
  if (resource === "personal" && method === "POST") {
    await input(req);
    return json(200, await mutate(() => store.personalSpace(user.username)));
  }
  if (resource === "organisations" && parts.length === 2) {
    if (method === "GET") {
      const data = await store.listOrganisations();
      return json(200, {
        organisations: data.organisations.filter((o: Input) =>
          auth.allow(user, o.id),
        ),
        warnings: user.admin ? data.warnings : [],
        notes: Boolean(ctx.dataSources?.notes && user.admin), // this person can add a list of notes
      });
    }
    if (method === "POST") {
      auth.admin(user);
      const data = await input(req);
      return json(201, await mutate(() => store.createOrganisation(data)));
    }
  }
  if (resource === "organisations" && parts.length === 3) {
    auth.require(user, project, write);
    if (method === "GET")
      return json(200, await store.getOrganisation(project));
    if (method === "PATCH") {
      const data = await input(req);
      return json(
        200,
        await mutate(() => store.updateOrganisation(project, data)),
      );
    }
  }
  // A data source that is not a project belongs to the organisation, so each of its projects can show it (F0.24-61).
  if (resource === "organisations" && parts[3] === "data-sources") {
    auth.require(user, project, method !== "GET");
    const { dataSources } = ctx, data = await input(req), who = whoOf(ctx, project);
    if (parts.length === 4 && method === "POST") {
      const made = await dataSources.prepare(project, data, null, who);
      return json(201, await mutate(() => dataSources.save(project, made)));
    }
    if (parts.length === 5 && method === "PATCH") {
      const made = await dataSources.prepare(project, data, parts[4], who);
      return json(200, await mutate(() => dataSources.save(project, made)));
    }
    if (parts.length === 5 && method === "DELETE") {
      await mutate(() => dataSources.remove(project, parts[4], who));
      return json(200, { ok: true });
    }
  }

  throw new Problem(404, "Pencils cannot find this endpoint.");
}
