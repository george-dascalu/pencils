// The Wells that are not projects: a calendar (F0.24-61), a Jira query (F0.24-63) or a list of notes (F0.24-64). The record
// of the organisation has their names. The link of a Well is a secret of this server or this device, and its data is a copy
// there: no note has them.
import { randomUUID } from "node:crypto";
import { Problem } from "./problem.js";
import { PRIORITIES, color, now as today, title } from "./values.js";
import { eventsBetween, readCalendar } from "./calendar-read.js";
import { jiraSite, jiraText, outsideSchema, readJira } from "./jira-read.js";
import { changeIssue, issueSteps } from "./jira-write.js";
import { changeNote, noteCard, noteCards, notesPlace, wordsOf } from "./notes-read.js";
import { validDate, validateDates } from "./model.js";

const MINUTE = 60_000, DAY = 86_400_000, FRESH = 15 * MINUTE, MOST = 50, LONGEST = 800;
const ID = /^w-[a-f0-9]{8}$/;
export const wellID = (value) => typeof value === "string" && ID.test(value);
const nothing = { get: async () => null, set: async () => {} };

function address(value) {
  const text = String(value || "").trim().replace(/^webcals?:/i, "https:");
  try { if (/^https?:$/.test(new URL(text).protocol)) return text; } catch { /* the message below */ }
  throw new Problem(400, "Enter the full link of the calendar. It starts with https:// or webcal://.");
}
const refused = (status) => (status === 401 || status === 403 ? "The calendar refused this link. Make a new link in the calendar app." : status === 404 || status === 410 ? "There is no calendar at this link." : `The calendar answered with the error ${status}.`);

// own: what the record has beside the name. link: the secret that the person `by` gives, or else the one that is here; null if
// this device has none. read(host, link, well) → the text of a new copy, and data(text) → what Pencils uses of it.
// change: the fields that a person can change at the source, if the Well allows it (`write`) and `mine` is true for the
// person. plan: the source does not get the dates, so they stay here (F0.24-65). fields: those of its cards. near: the source is on this computer, so it has no secret and the page waits for a new copy.
const tokenFor = (link, site) => { try { const key = JSON.parse(link); return key.site === site ? key : null; } catch { return null; } };
const KINDS = {
  calendar: {
    name: "the calendar",
    missing: "This device does not have the link of this calendar. Add the link in Settings → Wells.",
    own: () => ({}),
    link: (input, _own, here, old) => (input.link || !old ? address(input.link) : here),
    async read({ get }, link) {
      const { status, text } = await get(link);
      if (status !== 200) throw new Problem(400, refused(status));
      return text;
    },
    data: readCalendar,
  },
  jira: {
    name: "Jira",
    missing: "This device does not have the API token of this Well. Add the token in Settings → Wells.",
    own: (input, old) => ({ site: jiraSite(input.site ?? old?.site), jql: jiraText(input.jql ?? old?.jql) }),
    link({ email, token }, { site, jql }, here, old, by) {
      const text = (value) => String(value || "").trim();
      if (text(email) && text(token)) return JSON.stringify({ site, email: text(email), token: text(token), by });
      // A token goes only to the site that it is for, also if another person or a note changes the site.
      if (old?.site !== site || text(email) || text(token)) throw new Problem(400, "Enter the e-mail and the API token of this site.");
      const known = tokenFor(here, site);
      // A query reads what the account of the token can see, so only its own person can choose another one.
      if (known && jql !== old.jql && known.by !== by) throw new Problem(403, "Another person gave the API token of this Well. To change the query, enter your own e-mail and API token.");
      return known && here;
    },
    read: ({ get }, link, { jql }) => readJira(get, JSON.parse(link), jql),
    data: JSON.parse,
    fields: ["type", "status", "priority", "assignee", "start", "due", "parent", "tags"],
    plan: true,
    change: ["status"],
    // Jira writes the name of the person of the token beside each change.
    mine: (_host, link, { site }, { by }) => { const key = tokenFor(link, site); return Boolean(key) && key.by === by; },
  },
  notes: {
    name: "the notes",
    near: true,
    own: (input, old) => notesPlace({ folder: input.folder ?? old?.folder, tag: input.tag ?? old?.tag }),
    async read({ notes }, _link, place) {
      if (!notes) throw new Problem(400, "This server has no notes of Obsidian. Set OBSIDIAN_ROOT on the server first.");
      return noteCards(await notes(place));
    },
    data: JSON.parse,
    fields: ["status", "priority", "assignee", "start", "due", "tags"],
    change: ["status", "priority", "start", "due"],
    mine: (host) => Boolean(host.changeNote), // a server only reads the notes
  },
};
// The dates that a person gave to the issues of a Well: { issue: { start, due, start_time, due_time } }.
const DATES = ["start", "due", "start_time", "due_time"], NO_DATES = { start: null, due: null, start_time: null, due_time: null };
function planOf(value) {
  const plan = value && typeof value === "object" ? Object.entries(value).flatMap(([issue, dates]) => {
    const own = Object.fromEntries(DATES.flatMap((name) => (dates?.[name] ? [[name, dates[name]]] : [])));
    try { validateDates(own); } catch { return []; }
    return validDate(own.due) && (own.start || own.due) ? [[issue, own]] : [];
  }) : [];
  return plan.length ? { plan: Object.fromEntries(plan) } : {};
}
// The plan is only on the cards.
export const publicWell = ({ plan: _, ...well }) => well;
export const withoutPlans = (record) => (Array.isArray(record.wells) ? { ...record, wells: record.wells.map((well) => publicWell(well || {})) } : record);
// A file can hold what the form refuses.
export const outsideWells = (organisation) => (Array.isArray(organisation.wells) ? organisation.wells : []).flatMap((well) => {
  if (!wellID(well?.id) || !Object.hasOwn(KINDS, well.kind) || typeof well.title !== "string") return [];
  const { id, kind, title, color } = well, { own, change, plan } = KINDS[kind];
  try { return [{ id, kind, title, color: String(color), ...own(well), ...(change && well.write === true && { write: true }), ...(plan && planOf(well.plan)) }]; } catch { return []; }
});
const query = ({ site, jql, folder, tag }) => JSON.stringify([site, jql, folder, tag]);
const givesCards = (well) => Boolean(KINDS[well.kind].fields);
const reach = (kind, work) => work.catch((error) => { throw error instanceof Problem ? error : new Problem(400, `Pencils cannot reach ${KINDS[kind].name}.`); });
const NOT_HERE = "You cannot change this here. Change it in the program that the card comes from.";
// A card as a page gets it. Its plan takes the place of the dates of Jira, and source.due keeps that of Jira.
function shown(well, card, can) {
  const id = (one) => `${well.id}-${one}`, plan = well.plan?.[card.id];
  return { ...NO_DATES, ...card, ...(plan && { ...NO_DATES, ...plan }), id: id(card.id), parent: card.parent && id(card.parent), project: well.id, source: { ...card.source, fields: can, ...(plan && { due: card.due }) } };
}

export class Wells {
  copies = new Map(); // a Well -> what the last read gave
  near = new Map(); // the lists of notes that a page asked for
  // get(url, headers, body) → { status, text }. notes(place) → { vault, notes }, if there are any, and changeNote(path, work)
  // gives the properties of one to `work`. links and saved keep text by the
  // ID of a Well.
  constructor(store, { get, notes = null, changeNote = null, links, saved = nothing, patience = 4000 }) { Object.assign(this, { store, get, notes, changeNote, links, saved, patience }); }

  async read(well, link) {
    const { name, read, data } = KINDS[well.kind];
    const text = await read(this, link, well).catch((error) => { throw error instanceof Problem ? error : new Problem(400, `Pencils cannot reach ${name}.`); });
    return { text, data: data(text), query: query(well), at: Date.now(), tried: Date.now(), error: null };
  }
  // Reads the source before a save, outside the transaction, so a wrong link is never saved.
  // admin: this person can read each note of this computer, and so choose which ones other people see.
  async prepare(organisation, input, id = null, { by = null, admin = true } = {}) {
    const old = id ? outsideWells((await this.store.read(this.store.organisationFile(organisation))).data).find((well) => well.id === id) : null;
    if (id && !old) throw new Problem(404, "This Well is deleted.");
    const kind = old?.kind || input.kind;
    if (!Object.hasOwn(KINDS, kind)) throw new Problem(400, "Choose the kind of the Well.");
    const { near } = KINDS[kind];
    if (near && !admin) throw new Problem(403, "Only an administrator can change the notes of this server.");
    const own = KINDS[kind].own(input, old), here = near ? null : old && (await this.secret(id)), link = near ? null : KINDS[kind].link(input, own, here, old, by);
    const fresh = (near || link) && (link !== here || !old || query(own) !== query(old));
    return { id, input, kind, own, link, copy: fresh ? await this.read({ kind, ...own }, link) : null };
  }
  // A secret that this server cannot decrypt is as good as none: the person enters it again.
  async secret(id) {
    try { return await this.links.get(id); } catch (error) { console.error(`Pencils cannot read the secret of the Well ${id}: ${error.message}`); return null; }
  }
  async change(organisation, work) {
    const file = this.store.organisationFile(organisation), record = await this.store.read(file), known = outsideWells(record.data);
    // A newer Pencils on another device can have made a kind of Well that this one does not know. It stays.
    const others = (Array.isArray(record.data.wells) ? record.data.wells : []).filter((well) => well?.id && !known.some(({ id }) => id === well.id)), wells = [...work(known), ...others];
    await this.store.write(file, { ...record.data, wells: wells.length ? wells : undefined, updated: today() }, record.body, record); // undefined takes the property out of the file
  }
  async save(organisation, { id, input, kind, own, link, copy }) {
    let saved;
    await this.change(organisation, (wells) => {
      const old = wells.find((well) => well.id === id);
      if (id && !old) throw new Problem(404, "This Well is deleted.");
      if (!id && wells.length >= MOST) throw new Problem(400, `An organisation has up to ${MOST} Wells of this kind.`);
      saved = { id: id || `w-${randomUUID().slice(0, 8)}`, kind, title: title(input.title ?? old?.title), color: color(input.color || old?.color || "#5b7fa6"), ...own, ...(KINDS[kind].change && (input.write ?? old?.write) === true && { write: true }), ...(old?.plan && own.site === old.site && { plan: old.plan }) };
      return old ? wells.map((well) => (well === old ? saved : well)) : [...wells, saved];
    });
    if (copy) await this.keep(saved.id, link, copy, KINDS[kind].near);
    return publicWell(saved);
  }
  async keep(id, link, { text, ...copy }, near = false) {
    this.copies.set(id, copy);
    if (near) return; // the notes themselves are here
    await this.links.set(id, link);
    await this.saved.set(id, text && JSON.stringify({ at: copy.at, query: copy.query, text }));
  }
  // A deleted Well leaves each Leaf of its organisation too.
  async remove(organisation, id, { admin = true } = {}) {
    let near;
    await this.change(organisation, (wells) => {
      const gone = wells.find((well) => well.id === id);
      if (!gone) throw new Problem(404, "This Well is deleted.");
      near = KINDS[gone.kind].near;
      if (near && !admin) throw new Problem(403, "Only an administrator can change the notes of this server.");
      return wells.filter((well) => well !== gone);
    });
    for (const { id: project, leaf } of (await this.store.list(organisation)).projects) {
      if (!Array.isArray(leaf?.outside) || !leaf.outside.includes(id)) continue;
      const file = this.store.file(project, "project"), record = await this.store.read(file), outside = leaf.outside.filter((one) => one !== id);
      await this.store.write(file, { ...record.data, leaf: { ...leaf, outside }, updated: today() }, record.body, record);
    }
    if (!near) await this.keep(id, null, {});
    this.copies.delete(id);
    this.near.delete(id);
  }

  // The copy that is here. An old one starts a read, and copy.work is then the promise of it. A Well that fails keeps no
  // other one from the page.
  copy(well) { return this.kept(well).catch(({ message }) => ({ data: null, work: null, error: message })); }
  async kept(well) {
    const { id } = well, { data, missing, near } = KINDS[well.kind];
    let copy = this.copies.get(id);
    // Another device can change the query of a Well. The data of the old query is then of no use.
    if (copy?.query !== query(well)) {
      const { at = 0, query: asked, text } = JSON.parse((!copy && (await this.saved.get(id))) || "{}"), mine = text && asked === query(well);
      if (this.copies.get(id)?.query !== query(well)) this.copies.set(id, { query: query(well), at: mine ? at : 0, tried: mine ? at : 0, data: mine ? data(text) : null, error: null });
      copy = this.copies.get(id);
    }
    if (near) this.near.set(id, well);
    const link = near ? null : await this.secret(id);
    if (!near && (!link || (well.site && !tokenFor(link, well.site)))) return { ...copy, work: null, error: missing };
    if (Date.now() - copy.tried > (copy.error || near ? MINUTE : FRESH)) copy.work ||= this.again(well, link, copy).finally(() => { copy.work = null; });
    return copy;
  }
  async again(well, link, copy) {
    const { data, error } = copy, current = () => this.copies.get(well.id) === copy; // no: the Well has a new link, or it is deleted
    try {
      const { text, ...fresh } = await this.read(well, link);
      Object.assign(copy, fresh);
      if (current() && !KINDS[well.kind].near) await this.saved.set(well.id, JSON.stringify({ at: copy.at, query: copy.query, text }));
    } catch (problem) { Object.assign(copy, { error: problem.message, tried: Date.now() }); }
    if (!current()) return;
    // The pages ask for the events of a calendar, and get the cards with those of the Leaf: they must know of new ones.
    if (givesCards(well) && (error !== copy.error || JSON.stringify(data) !== JSON.stringify(copy.data))) copy.version = this.store.announce({ project: well.id, kind: "well", id: well.id });
  }
  // The path of a note that is a card of this Well.
  note(id, card) { return this.copies.get(id)?.data?.cards?.find((one) => `${id}-${one.id}` === card)?.source.key; }
  // A note of this computer changed. The open pages get the new cards without a question.
  async changed() {
    for (const [id, well] of this.near) if (this.copies.has(id)) { this.copies.get(id).tried = 0; await this.copy(well); }
  }
  wait(work) { return Promise.race([work, new Promise((done) => setTimeout(done, this.patience))]); }
  // The cards of these Wells, with what the page must say about each one. A slow Jira does not keep a Leaf waiting: the
  // cards come with the next change. who: { by, write }, the person and whether they can change this organisation.
  cards(wells, who) {
    return Promise.all(wells.filter(givesCards).map(async (well) => {
      const copy = await this.copy(well);
      if (copy.work && (!copy.data || KINDS[well.kind].near)) await this.wait(copy.work);
      const { cards = [], more = false } = copy.data || {}, can = await this.can(well, who);
      return {
        well: { ...publicWell(well), ...(copy.error && { error: copy.error, at: copy.at }), ...(more && { more }), ...(copy.work && !copy.data && { reading: true }) }, config: outsideSchema(well.title, KINDS[well.kind].fields),
        cards: cards.map((card) => shown(well, card, can)),
      };
    }));
  }
  // The fields of a card of this Well that this person can change.
  async can(well, { by = null, write = false } = {}) {
    const { change = [], mine, plan, near } = KINDS[well.kind];
    return write ? [...(plan ? DATES : []), ...(well.write && mine(this, near ? null : await this.secret(well.id), well, { by }) ? change : [])] : [];
  }
  async find(id) {
    for (const { id: organisation } of (await this.store.listOrganisations()).organisations) {
      const well = outsideWells((await this.store.read(this.store.organisationFile(organisation))).data).find((one) => one.id === id);
      if (well && givesCards(well)) return { organisation, well };
    }
    throw new Problem(404, "This Well is deleted.");
  }
  async one(well, id) {
    const copy = await this.copy(well);
    if (copy.work && !copy.data) await this.wait(copy.work);
    const card = copy.data?.cards.find((one) => `${well.id}-${one.id}` === id);
    if (!card) throw new Problem(404, "This card is not in its Well now.");
    return card;
  }
  // Puts one new card into the copy, so that the page need not wait for the next read.
  async put(well, card) {
    const copy = this.copies.get(well.id);
    if (!copy?.data) return;
    const data = { ...copy.data, cards: copy.data.cards.map((one) => (one.id === card.id ? card : one)) };
    Object.assign(copy, { data, version: this.store.announce({ project: well.id, kind: "well", id: well.id }) });
    if (!KINDS[well.kind].near) await this.saved.set(well.id, JSON.stringify({ at: copy.at, query: copy.query, text: JSON.stringify(data) }));
  }
  // The steps that the workflow of Jira lets this card take.
  async steps(well, id, who) {
    const card = await this.one(well, id), can = await this.can(well, who);
    if (well.kind !== "jira" || !can.includes("status")) throw new Problem(403, NOT_HERE);
    return { ...shown(well, card, can), steps: await reach(well.kind, issueSteps(this.get, JSON.parse(await this.secret(well.id)), card.id)) };
  }
  // One change of one card. The source gets it first, and the answer is the card as it then is. mutate: for the plan, which
  // is in the note of the organisation.
  async edit({ organisation, well }, id, { revision, ...change }, who, mutate) {
    const can = await this.can(well, who), names = Object.keys(change), { plan, near } = KINDS[well.kind];
    if (!names.length || names.some((name) => !can.includes(name === "step" && !near ? "status" : name))) throw new Problem(403, NOT_HERE);
    if (change.status !== undefined && !outsideSchema("", []).statuses.includes(change.status)) throw new Problem(400, "Choose a status of this card.");
    if (change.priority !== undefined && !PRIORITIES.includes(change.priority)) throw new Problem(400, "Choose a valid priority.");
    let card = await this.one(well, id);
    const now = shown(well, card, can), dated = names.some((name) => DATES.includes(name));
    const datesOf = (one) => {
      const old = shown(one, card, can), dates = Object.fromEntries(DATES.map((name) => [name, (name in change ? change[name] : old[name]) || null]));
      if (!validDate(dates.due)) throw new Problem(400, "Due must be a valid date.");
      validateDates(dates);
      return dates;
    };
    if (dated) datesOf(well);
    if (near) {
      // A page sends both dates, and a note can have a start that no card can show. What the card shows already stays as it is.
      const news = Object.fromEntries(names.filter((name) => (change[name] || null) !== (now[name] || null)).map((name) => [name, change[name]]));
      if (!Object.keys(news).length) return now;
      const words = wordsOf(this.copies.get(well.id).data.cards);
      let props;
      await this.changeNote(card.source.key, (own) => { changeNote(own, news, words); props = { ...own }; });
      const next = noteCard({ file: card.source.key, props, created: card.created, updated: Date.now() }, "");
      card = { ...next, source: { ...card.source, status: next.source.status } };
      await this.put(well, card);
    } else if (change.status || change.step) {
      const { card: next, stale } = await reach(well.kind, changeIssue(this.get, JSON.parse(await this.secret(well.id)), card.id, change, revision)), reads = this.copies.get(well.id)?.work;
      card = next;
      await this.put(well, card);
      reads?.then(() => this.put(well, next)); // it asked before this change
      if (stale) throw new Problem(409, "This issue changed in Jira. Look at it and change it again.");
    }
    // shortcut: a plan stays until a person clears it, also if its issue is not in this copy, because another person or device
    // can have it. Take old ones out when the note of an organisation gets too long.
    if (dated && plan) await mutate(() => this.change(organisation, (wells) => wells.map((one) => {
      if (one.id !== well.id) return one;
      const dates = datesOf(one), own = dates.start || dates.due !== card.due, { plan: old = {}, ...rest } = one, { [card.id]: _, ...others } = old; // not own: a new day in Jira then shows here too
      well = { ...rest, ...planOf({ ...others, ...(own && { [card.id]: dates }) }) };
      return well;
    })));
    return shown(well, card, can);
  }
  // True if one of these Wells has other cards than at this version of the store. It starts a read of an old copy.
  async newer(wells, since) {
    return (await Promise.all(wells.filter(givesCards).map((well) => this.copy(well)))).some((copy) => copy.version > since);
  }
  // The events of these calendars for the days from..to, on the clock of the person.
  async events(wells, { from, to, zone }) {
    const day = (value) => /^\d{4}-\d\d-\d\d$/.test(value || "") && !Number.isNaN(Date.parse(value)), days = (Date.parse(to) - Date.parse(from)) / DAY;
    if (!day(from) || !day(to) || !(days >= 0 && days <= LONGEST)) throw new Problem(400, `Ask for the events of up to ${LONGEST} days.`);
    try { new Intl.DateTimeFormat("en", { timeZone: zone || undefined }); } catch { throw new Problem(400, "This time zone is not known."); }
    const parts = await Promise.all(wells.filter((well) => well.kind === "calendar").map(async (well) => {
      const { id, title } = well, answer = { id, title, at: null, error: null, unread: 0, reading: false };
      try {
        const copy = await this.copy(well);
        // A slow calendar keeps nobody waiting: the page asks again soon.
        if (copy.work) await this.wait(copy.work);
        Object.assign(answer, { at: copy.at || null, error: copy.error, unread: copy.data?.unread || 0, reading: Boolean(copy.work) });
        return { answer, events: copy.data ? eventsBetween(copy.data, from, to, zone || "UTC").map((one) => ({ ...one, id: `${id} ${one.id}`, well: id })) : [] };
      } catch (error) { return { answer: { ...answer, error: error.message }, events: [] }; }
    }));
    return { wells: parts.map((part) => part.answer), events: parts.flatMap((part) => part.events) };
  }
}
