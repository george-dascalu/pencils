import { APP_VERSION } from "../../public/app-version.js";
import { BODIES, BODY } from "./bodies.js";
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyReply,
  type HTTPMethods,
} from "fastify";
import http from "node:http";
import https from "node:https";
import type { TLSSocket } from "node:tls";
import { fileURLToPath } from "node:url";
import { Auth } from "../auth.js";
import { Sources } from "../sources.js";
import { sourceAccess } from "../source-access.js";
import { MiroImport } from "../miro-import.js";
import { Automations } from "../automations.js";
import { AuditLog } from "../audit.js";
import { RecordIndex } from "../record-index.js";
import { Diagnostics, requestLine, requestPath } from "../diagnostics.js";
import { Capture } from "../capture.js";
import { CalendarFeeds } from "../calendar-feed.js";
import { Bookmarks } from "../bookmarks.js";
import { Hotkeys } from "../hotkeys.js";
import { hotkeysRoutes } from "./routes/hotkeys.js";
import { Bar } from "../bar.js";
import { SearchItems } from "../search-items.js";
import { Problem } from "../problem.js";
import { staticAssets, acceptedEncoding } from "../static-assets.js";
import { promisify } from "node:util";
import { brotliCompress, gzip, constants } from "node:zlib";
import { BACKUP_BYTES } from "../../public/backup-limits.js";
import { authorizeWrite } from "./access.js";
import { newCardHome, dataSourceRequest } from "../source-join.js";
import { DataSources } from "../data-sources.js";
import { dataSourceHost } from "../data-source-host.js";
import { displayName } from "./helpers.js";
import { mime } from "./helpers.js";
import type {
  Handler,
  LegacyService,
  RequestContext,
  Services,
} from "./contracts.js";
import { authenticationRoutes } from "./routes/authentication.js";
import { workspaceRoutes } from "./routes/workspace.js";
import { projectsRoutes } from "./routes/projects.js";
import { importsRoutes } from "./routes/imports.js";
import { documentsRoutes } from "./routes/documents.js";
import { boardsRoutes } from "./routes/boards.js";
import { attachmentsRoutes } from "./routes/attachments.js";
import { recordsRoutes } from "./routes/records.js";
import { captureRoutes } from "./routes/capture.js";
import { calendarFeedRoutes } from "./routes/calendar-feed.js";
import { bookmarksRoutes } from "./routes/bookmarks.js";
import { homeRoutes } from "./routes/home.js";
import { Home } from "../home.js";
import { Visits } from "../visits.js";
import { barRoutes } from "./routes/bar.js";
import { searchItemsRoutes } from "./routes/search-items.js";

interface ServerOptions {
  auth?: LegacyService;
  sources?: Record<string, unknown>;
  miro?: Record<string, unknown>;
  dataSources?: Record<string, unknown>;
  tls?: https.ServerOptions;
  productionAssets?: boolean;
}
const methods: HTTPMethods[] = ["GET", "POST", "PATCH", "DELETE"];

export function createServer(
  store: LegacyService,
  options: ServerOptions = {},
) {
  const publicDir = fileURLToPath(new URL("../../public/", import.meta.url));
  const vendor = Object.fromEntries(
    Object.entries({
      "/vendor/turndown.js": "turndown/lib/turndown.browser.es.js",
      "/vendor/turndown-gfm.js":
        "turndown-plugin-gfm/lib/turndown-plugin-gfm.browser.es.js",
      "/vendor/marked.js": "marked/lib/marked.esm.js",
      "/vendor/purify.js": "dompurify/dist/purify.es.mjs",
      "/vendor/idiomorph.js": "idiomorph/dist/idiomorph.esm.js",
    }).map(([key, file]) => [
      key,
      new URL(`../../node_modules/${file}`, import.meta.url),
    ]),
  );
  const serveAsset = staticAssets({
    publicDir: publicDir.replace(/\/$/, ""),
    builtDir: fileURLToPath(new URL("../../dist/public", import.meta.url)),
    vendor,
    mime,
    production:
      options.productionAssets ?? process.env.NODE_ENV === "production",
  });
  const auth = options.auth || new Auth(store);
  const bookmarks = new Bookmarks(store, auth);
  const sources = new Sources(store, auth, options.sources);
  const services: Services = {
    store,
    auth,
    sources,
    dataSources: new DataSources(store, dataSourceHost(store, sources, options.dataSources)),
    miro: new MiroImport(store, auth, options.miro),
    automations: new Automations(store, auth),
    index: new RecordIndex(store),
    diagnostics: new Diagnostics(),
    capture: new Capture(store, auth),
    calendarFeeds: new CalendarFeeds(store, auth),
    bookmarks,
    bar: new Bar(store, bookmarks),
    hotkeys: new Hotkeys(store, bookmarks),
    searchItems: new SearchItems(store, bookmarks),
    home: new Home(store),
    visits: new Visits(store, bookmarks),
    embed: (options as { home?: Record<string, unknown> }).home || {},
    rooms: new Map(),
    audit: new AuditLog(store),
  };
  store.watch();
  store.audit = services.audit;
  services.sources.start();
  store.automations = services.automations;
  // Keep the Node server interface used by tools/tests. Requests wait for Fastify
  // registration even when callers use server.listen() directly.
  let ready: Promise<unknown>;
  const app = Fastify({
    bodyLimit: BODY.bytes,
    exposeHeadRoutes: false,
    ajv: {
      customOptions: {
        coerceTypes: false,
        removeAdditional: false,
        useDefaults: false,
      },
    },
    serverFactory(handler) {
      const dispatch: http.RequestListener = (req, res) => {
        ready.then(
          () => handler(req, res),
          () => {
            res.writeHead(503);
            res.end("The server starts now.");
          },
        );
      };
      return options.tls
        ? https.createServer(options.tls, dispatch)
        : http.createServer(dispatch);
    },
  });
  // Preserve empty JSON writes used by restore/logout, with Fastify's body limits
  // and prototype-poisoning checks. ZIP imports stay streamed and explicitly bounded.
  const parseJSON = app.getDefaultJsonParser("error", "error");
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (req, body, done) => {
      parseJSON(req, String(body || "{}"), done);
    },
  );
  app.addContentTypeParser("application/zip", (_req, stream, done) =>
    done(null, stream),
  );
  app.addHook("onRequest", async (request, reply) => {
    const req = request.raw;
    const headers = securityHeaders(req);
    reply.headers(headers);
    const started = performance.now();
    reply.raw.once("finish", () => {
      if (!request.url.startsWith("/api/")) return;
      const path = requestPath(request.url, request.routeOptions.url),
        duration = performance.now() - started,
        status = reply.raw.statusCode;
      services.diagnostics.request(path, duration, status);
      const line = requestLine(request.method, path, status, duration, (req as { pencilsError?: string }).pencilsError);
      if (line) console.log(line);
      if (status >= 400)
        services.diagnostics.failure(request.method, path, status, duration, (req as { pencilsError?: string }).pencilsError);
    });
    if (!request.url.startsWith("/api/")) return;
    if (!methods.includes(request.method as HTTPMethods))
      throw new Problem(405, "The server does not accept this method.");
    if (request.method !== "GET") {
      const type = req.headers["content-type"] || "";
      if (
        !type.startsWith("application/json") &&
        !(
          request.url.split("?")[0] === "/api/backups/upload" &&
          request.method === "POST" &&
          type === "application/zip"
        )
      )
        throw new Problem(415, "Use application/json.");
      if (req.headers.origin) {
        let host: string;
        try {
          host = new URL(req.headers.origin).host;
        } catch {
          throw new Problem(403, "The server does not accept writes from another origin.");
        }
        if (host !== req.headers.host)
          throw new Problem(403, "The server does not accept writes from another origin.");
      }
    }
  });
  // API JSON over 1 KB goes out compressed (F0.22-39): a big project's cards are megabytes of text.
  const compress = { br: promisify(brotliCompress), gzip: promisify(gzip) };
  app.addHook("onSend", async (request, reply, payload) => {
    if (typeof payload !== "string" || payload.length < 1024 || !String(reply.getHeader("content-type")).startsWith("application/json"))
      return payload;
    const encoding = acceptedEncoding(request.headers["accept-encoding"]) as "br" | "gzip" | undefined;
    if (!encoding) return payload;
    reply.header("Content-Encoding", encoding).header("Vary", [reply.getHeader("vary"), "Accept-Encoding"].filter(Boolean).join(", "));
    return encoding === "br"
      ? compress.br(payload, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
      : compress.gzip(payload);
  });
  app.setErrorHandler((error: any, request, reply) => {
    const status = error.status || error.statusCode || 500;
    const broken = status >= 500 && !(status === 503 && error instanceof Problem); // 503: a part is away for now, and the text says which
    if (broken) console.error(error);
    // Settings → Debug shows administrators the real message, also of a server error.
    (request.raw as { pencilsError?: string }).pencilsError = String(error.message || error);
    reply
      .code(status)
      .header("Cache-Control", "no-store")
      .send({
        error:
          broken
            ? "The server did not complete this request. Check the server logs and vault permissions."
            : error.validation
              ? "The request is not correct: " + error.message
              : error.shown && !(request.raw as { pencilsAdmin?: boolean }).pencilsAdmin
                ? error.shown
                : error.message,
      });
  });
  const wrap =
    (handler: Handler, publicRoute = false) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const req = request.raw as RequestContext["req"];
      req.pencilsInput = request.body as RequestContext["req"]["pencilsInput"];
      const url = new URL(request.url, "http://localhost");
      const parts = url.pathname.split("/").filter(Boolean);
      const [, resource, project, kind, id] = parts;
      const user = await auth.user(req);
      (req as { pencilsAdmin?: boolean }).pencilsAdmin = !!user?.admin;
      if (!publicRoute && !user)
        throw new Problem(401, "Sign in to continue.");
      const ctx: RequestContext = {
        ...services,
        request,
        reply,
        req,
        res: reply.raw,
        url,
        parts,
        resource,
        project,
        kind,
        id,
        user,
        method: request.method,
        write: request.method !== "GET",
        headers: securityHeaders(req),
        json: (status, data) =>
          reply.code(status).header("Cache-Control", "no-store").send(data),
        bytes: (data, type, extra = {}) =>
          reply
            .code(200)
            .header("Cache-Control", "no-store")
            .headers(extra)
            .type(type)
            .send(data),
        authorizeWrite: () => authorizeWrite(ctx),
        mutate: (fn) =>
          store.mutate(async () => {
            await authorizeWrite(ctx);
            return fn();
          }, { project: resource === "projects" ? ctx.project : undefined, user: !auth.enabled ? displayName(req) : user?.name || user?.username,
            action: resource === "history" ? "restored" : undefined }),
      };
      const answer = async () => {
        await store.ready();
        if (resource === "projects" && (await dataSourceRequest(ctx))) return;
        if (resource === "projects" && project) {
          const record = await store.steady(() => store.read(store.file(project, "project")));
          auth.require(user, record.data.organisation);
          if (!sourceAccess(user, record.data))
            throw new Problem(403, "This project has private source data.");
          const home = await newCardHome(ctx, record);
          auth.require(
            user,
            (home || record).data.organisation,
            ctx.write && parts[5] !== "presence" && kind !== "query",
          );
          if (home) ctx.project = parts[2] = home.id;
        }
        // A file can get another name while this reads. "Not found" would be wrong then, and a page drops its offline copy for it.
        await (ctx.write || publicRoute ? handler(ctx) : store.steady(() => handler(ctx)));
      };
      try { await answer(); } catch (error) {
        // Obsidian on this computer can have given the file another name a moment ago. A save that failed changed nothing.
        const place = resource === "projects" ? store.of(project) : ctx.write ? null : store;
        if ((error as Problem).status !== 404 || !(await place?.missed?.())) throw error;
        await answer();
      }
      // SSE and streamed redirects deliberately use the raw response.
      if (reply.raw.headersSent && !reply.sent) reply.hijack();
      return reply;
    };
  function route(
    urls: string[],
    handler: Handler,
    publicRoute = false,
    { schema: body, bytes: bodyLimit } = BODY,
  ) {
    for (const url of urls)
      for (const method of methods)
        app.route({
          method,
          url,
          bodyLimit,
          schema:
            method === "GET" || url === "/api/backups/upload"
              ? undefined
              : { body },
          handler: wrap(handler, publicRoute),
        });
  }
  app.get("/api/health", async (_req, reply) => reply.header("Cache-Control", "no-store").send({ ok: true, version: APP_VERSION }));
  route(
    ["/api/session", "/api/miro-callback", "/api/source-callback/:provider"],
    authenticationRoutes,
    true,
  );
  route(
    [
      "/api/accounts",
      "/api/diagnostics",
      "/api/search",
      "/api/changes",
      "/api/events",
      "/api/overview",
      "/api/personal",
      "/api/history",
      "/api/trash",
      "/api/organisations",
      "/api/organisations/:organisation",
      "/api/organisations/:organisation/data-sources",
      "/api/organisations/:organisation/data-sources/:source",
      "/api/backups",
      "/api/backups/:backup",
      "/api/backups/:backup/:action",
    ],
    workspaceRoutes,
  );
  route(["/api/backups/upload"], workspaceRoutes, false, { ...BODY, bytes: BACKUP_BYTES });
  route(["/api/capture"], captureRoutes, true, { ...BODY, bytes: 64_000 });
  route(["/api/capture-tokens", "/api/capture-tokens/:project"], captureRoutes);
  route(["/api/calendar/*"], calendarFeedRoutes, true, { ...BODY, bytes: 1_000 });
  route(["/api/projects/:project/calendar-feed"], calendarFeedRoutes);
  route(["/api/bookmarks"], bookmarksRoutes);
  route(["/api/home", "/api/home/embed"], homeRoutes);
  route(["/api/visits"], homeRoutes, false, { ...BODY, bytes: 64_000 });
  route(["/api/bar"], barRoutes);
  route(["/api/search-items"], searchItemsRoutes);
  route(["/api/hotkeys"], hotkeysRoutes);
  route(
    ["/api/projects", "/api/projects/:project", "/api/demo", "/api/projects/:project/trash", "/api/projects/:project/audit", "/api/projects/:project/events", "/api/project-key"],
    projectsRoutes,
  );
  route(
    [
      "/api/projects/:project/documents",
      "/api/projects/:project/documents/:id",
    ],
    documentsRoutes,
    false,
    BODIES.documents,
  );
  route(["/api/projects/:project/notes"], documentsRoutes);
  route(["/api/projects/:project/documents/:id/table"], documentsRoutes);
  route(
    [
      "/api/projects/:project/tasks",
      "/api/projects/:project/tasks/:id",
      "/api/projects/:project/tasks/:id/restore",
      "/api/projects/:project/tasks/:id/log",
    ],
    recordsRoutes,
    false,
    BODIES.tasks,
  );
  route(
    ["/api/projects/:project/boards", "/api/projects/:project/boards/:id"],
    recordsRoutes,
    false,
    BODIES.boards,
  );
  route(
    ["/api/projects/:project/boards/:id/:action"],
    boardsRoutes,
    false,
    BODIES.boards,
  );
  route(
    [
      "/api/projects/:project/attachments",
      "/api/projects/:project/attachments/:id",
      "/api/projects/:project/sketches",
    ],
    attachmentsRoutes,
    false,
    BODIES.attachments,
  );
  for (const kind of [
    "miro",
    "sources",
    "automations",
    "delta",
    "query",
    "import",
  ])
    route(
      [
        `/api/projects/:project/${kind}`,
        `/api/projects/:project/${kind}/:id`,
        `/api/projects/:project/${kind}/:id/:action`,
      ],
      importsRoutes,
      false,
      BODIES[kind],
    );
  app.setNotFoundHandler(async (request, reply) => {
    if (request.url.startsWith("/api/"))
      throw new Problem(404, "Pencils cannot find this endpoint.");
    if (!["GET", "HEAD"].includes(request.method))
      throw new Problem(405, "The server does not accept this method.");
    if (
      !(await serveAsset(
        request.raw,
        reply.raw,
        new URL(request.url, "http://localhost").pathname,
        securityHeaders(request.raw),
      ))
    )
      throw new Problem(404, "Not found.");
    reply.hijack();
  });
  ready = Promise.resolve(app.ready());
  ready.catch((error) => app.server.emit("error", error));
  // Trash keeps deleted items for 30 days, the audit log its entries for 365 (T92, T93) and history
  // thins earlier versions over 90 days (F0.22-38): a minute after starting, then hourly.
  const maintain = () => {
    store.purgeTrash().catch((error: Error) => console.error(`Trash: ${error.message}`));
    store.pruneHistory().catch((error: Error) => console.error(`History: ${error.message}`));
    services.audit.purge();
  };
  const maintenance = [setTimeout(maintain, 60_000), setInterval(maintain, 3_600_000)];
  for (const timer of maintenance) timer.unref();
  app.server.on("close", () => {
    for (const timer of maintenance) clearInterval(timer);
    services.miro.close();
    services.sources.close();
    services.automations.close();
    store.automations = null;
    services.index.close();
    store.close();
  });
  return app.server;
}

function securityHeaders(req: http.IncomingMessage): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src https: http:; form-action 'self'",
    ...((req.socket as TLSSocket).encrypted
      ? { "Strict-Transport-Security": "max-age=31536000" }
      : {}),
  };
}
