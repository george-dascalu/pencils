import { PersonalLists } from "./bookmarks.js";
import { addressLimit, newToken, tokenHash, tokenOwner } from "./capture.js";
import { calendarFeed } from "./icalendar.js";
import { schema } from "./model.js";
import { Problem } from "./problem.js";
import { sourceAccess } from "./source-access.js";

// One secret, read-only calendar link per project, made in Settings → Connections. Like a capture token it
// is kept only as a SHA-256 hash, shown once, and works only while its maker may open the project.
export class CalendarFeeds extends PersonalLists {
  constructor(store, auth) {
    super(store, "calendar-feeds.json");
    this.auth = auth;
    this.limit = addressLimit("Too many calendar requests. Try again in a minute.");
  }
  // The project a link opens, or null once it or its maker's access is gone.
  async project(id, entry) {
    const account = entry && (await tokenOwner(this.auth, entry.username));
    if (!account) return null;
    let record;
    try {
      record = await this.store.read(this.store.file(id, "project"));
    } catch {
      return null;
    }
    return this.auth.allow(account, record.data.organisation) && sourceAccess(account, record.data) ? record.data : null;
  }
  async status(id) {
    const entry = (await this.all())[id];
    return { created: (await this.project(id, entry)) ? entry.created : null };
  }
  // Run create and cancel inside ctx.mutate(), which checks access and writes the audit entry.
  async create(user, id) {
    if ((await this.store.read(this.store.file(id, "project"))).data.personal) throw new Problem(400, "Your personal space has no cards.");
    const token = newToken(), created = new Date().toISOString(), address = `/api/calendar/${token}.ics`;
    const link = process.env.APP_ORIGIN ? new URL(address, process.env.APP_ORIGIN).href : address;
    this.audit(id, "created");
    await this.save({ ...(await this.all()), [id]: { username: user.username, created, hash: tokenHash(token) } });
    return { link, created };
  }
  async cancel(id) {
    const { [id]: entry, ...rest } = await this.all();
    if (!entry) throw new Problem(404, "This project has no calendar link.");
    this.audit(id, "cancelled");
    await this.save(rest);
    return { ok: true };
  }
  audit(project, action) {
    this.store.auditRecord(null, { data: { kind: "link", project, id: "calendar-feed", title: "Calendar feed" } }, action);
  }
  async feed(name, address) {
    this.limit(address);
    const token = /^([A-Za-z0-9_-]{43})\.ics$/.exec(name)?.[1], hash = token && tokenHash(token);
    const [id, entry] = (token && Object.entries(await this.all()).find(([, e]) => e.hash === hash)) || [];
    const project = await this.project(id, entry);
    if (!project) throw new Problem(404, "Not found.");
    const { items } = await this.store.children(id, "tasks", { shared: true });
    return calendarFeed({ title: project.title, tasks: items, done: schema(project.schema).done });
  }
}
