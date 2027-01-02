import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Problem } from "./problem.js";
import { sourceAccess } from "./source-access.js";
import { lineReader, lineTags } from "./card-line.js";
import { validDate } from "./model.js";

// Phone quick capture (owner request, 29 Oct 2026): an iOS Shortcut posts text with a token made in
// Settings → Account & phone, and the text becomes a card in the token's project. Tokens are kept only as
// SHA-256 hashes, act as their owner with that person's access checked on every capture, and can
// only add cards, and entries to the trackers of that project.
export const tokenHash = (token) => createHash("sha256").update(String(token)).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
// The person who made a token, as they are now, or undefined once their account is gone.
export async function tokenOwner(auth, username) {
  const account = auth.enabled ? (await auth.accounts()).find((u) => u.username === username) : { username, admin: true, organisations: {} };
  return account && auth.public(account);
}
// Thirty requests a minute from one address, for routes that take a token instead of a session.
export function addressLimit(message) {
  const attempts = new Map();
  return (address) => {
    const now = Date.now(), recent = (attempts.get(address) || []).filter((t) => t > now - 60_000);
    if (recent.length >= 30) throw new Problem(429, message);
    attempts.set(address, [...recent, now]);
    if (attempts.size > 10000) attempts.delete(attempts.keys().next().value);
  };
}

// The first line is the title, with a type, a date, a time and #tags as in card-line.js; the rest is the
// description. #tags and "inbox" tag the card. The project of the token takes each line: a token adds to one only.
// One line alone can be an entry of a tracker (`entry`). `now` is the time of the phone, or else of the server.
export function captureCard(text, project, cards, now) {
  const [first, ...rest] = text.replace(/\r\n?/g, "\n").trim().split("\n");
  const { project: _, title, tags: named, entry, ...fields } = lineReader(project ? [project] : [], project?.id, cards)(first, now);
  const tags = [...new Set([...named, ...lineTags(rest.join("\n"))])].slice(0, 29);
  return {
    ...fields,
    title: title.slice(0, 300),
    body: title.length > 300 ? text.trim() : rest.join("\n").trim(),
    tags: [...tags.filter((t) => t !== "inbox"), "inbox"],
    ...(entry && !rest.length && { entry }),
  };
}
// The day and the hour on the clock of the phone ("2027-07-01T08:10:33+01:00"), because the server can be in another time zone.
// Null for a text that is no time: a Shortcut shows no error, so the line then becomes a card and not an entry at a wrong time.
function phoneTime(at) {
  const [, day, clock] = /^(\d{4}-\d\d-\d\d)[T ]((?:[01]\d|2[0-3]):[0-5]\d)/.exec(at) || [];
  return day && validDate(day) ? new Date(`${day}T${clock}`) : null;
}

export class Capture {
  constructor(store, auth) {
    this.store = store;
    this.auth = auth;
    this.file = path.join(store.root, ".pencils", "capture-tokens.json");
    this.limit = addressLimit("Too many captures. Try again in a minute.");
  }
  async tokens() {
    await this.store.safe(this.file);
    try {
      return JSON.parse(await fs.readFile(this.file, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
  async save(tokens) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(tokens, null, 2), { mode: 0o600 });
    await fs.rename(temporary, this.file);
  }
  // The project a token may add cards to, if this person can still add cards there.
  async project(user, id) {
    let record;
    try {
      record = await this.store.read(this.store.file(id, "project"));
    } catch {
      throw new Problem(404, "Project not found.");
    }
    if (record.data.personal) throw new Problem(400, "Choose a team project; your personal space has no cards.");
    if (!this.auth.allow(user, record.data.organisation, true) || !sourceAccess(user, record.data))
      throw new Problem(403, "You can't add cards to this project.");
    return record.data;
  }
  async list(user) {
    return (await this.tokens()).filter((t) => t.username === user.username).map(({ id, project, created }) => ({ id, project, created }));
  }
  async create(user, project) {
    if (typeof project !== "string") throw new Problem(400, "Choose a project.");
    await this.project(user, project);
    const tokens = await this.tokens();
    if (tokens.filter((t) => t.username === user.username).length >= 10) throw new Problem(400, "Revoke a capture token before making another.");
    const token = newToken(), entry = { id: randomUUID(), username: user.username, project, created: new Date().toISOString() };
    await this.save([...tokens, { ...entry, hash: tokenHash(token) }]);
    return { ...entry, token };
  }
  async revoke(user, id) {
    const tokens = await this.tokens();
    if (!tokens.some((t) => t.id === id && t.username === user.username)) throw new Problem(404, "Capture token not found.");
    await this.save(tokens.filter((t) => t.id !== id));
    return { ok: true };
  }
  async capture(authorization, input, address) {
    this.limit(address);
    const token = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(authorization || "")?.[1];
    const text = input?.text;
    // Checked in the store's queue, so a token revoked or access removed just before still stops it.
    return this.store.mutate(async () => {
      const entry = token && (await this.tokens()).find((t) => t.hash === tokenHash(token));
      const account = entry && (await tokenOwner(this.auth, entry.username));
      if (!account) throw new Problem(401, "Unknown capture token. Make a new one in Settings → Account & phone.");
      if (typeof text !== "string" || !text.trim() || text.length > 50_000) throw new Problem(400, "Send the text to capture, up to 50,000 characters.");
      const project = await this.project(account, entry.project);
      this.store.auditUser = account.username;
      const now = input.at ? phoneTime(input.at) : new Date();
      const { entry: line, ...fields } = captureCard(text, project, now ? (await this.store.children(entry.project, "tasks", { shared: true })).items : [], now || undefined);
      const logged = line && await this.store.logLine(entry.project, line, true); // a second try of the phone sends the same minute
      const card = logged || await this.store.createTask(entry.project, fields);
      return { id: card.id, key: card.key, title: card.title, project: entry.project, ...(logged && { logged: line.add.slice(2) }) };
    });
  }
}
