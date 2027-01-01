// The Wells that are not projects (F0.24-61): a calendar that another program keeps. The record of the organisation has
// their names. The link of a Well is a secret of this server or this device, and its data is a copy there: no note has them.
import { randomUUID } from "node:crypto";
import { Problem } from "./problem.js";
import { color, now, title } from "./values.js";
import { eventsBetween, readCalendar } from "./calendar-read.js";

const MINUTE = 60_000, DAY = 86_400_000, FRESH = 15 * MINUTE, MOST = 50, LONGEST = 800;
const KINDS = ["calendar"], ID = /^w-[a-f0-9]{8}$/;
export const wellID = (value) => typeof value === "string" && ID.test(value);
const nothing = { get: async () => null, set: async () => {} };

// A file can hold what the form refuses.
export const outsideWells = (organisation) => (Array.isArray(organisation.wells) ? organisation.wells : [])
  .filter((well) => wellID(well?.id) && KINDS.includes(well.kind) && typeof well.title === "string").map(({ id, kind, title, color }) => ({ id, kind, title, color: String(color) }));

function address(value) {
  const text = String(value || "").trim().replace(/^webcals?:/i, "https:");
  try { if (/^https?:$/.test(new URL(text).protocol)) return text; } catch { /* the message below */ }
  throw new Problem(400, "Enter the full link of the calendar. It starts with https:// or webcal://.");
}
const refused = (status) => (status === 401 || status === 403 ? "The calendar refused this link. Make a new link in the calendar app." : status === 404 || status === 410 ? "There is no calendar at this link." : `The calendar answered with the error ${status}.`);

export class Wells {
  copies = new Map(); // a Well -> what the last read gave
  // get(url) → { status, text }. links and saved keep text by the ID of a Well.
  constructor(store, { get, links, saved = nothing, patience = 4000 }) { Object.assign(this, { store, get, links, saved, patience }); }

  async read(link) {
    const { status, text } = await this.get(link).catch((error) => { throw error instanceof Problem ? error : new Problem(400, "Pencils cannot reach the calendar."); });
    if (status !== 200) throw new Problem(400, refused(status));
    return { text, data: readCalendar(text), at: Date.now(), tried: Date.now(), error: null };
  }
  // Reads the calendar before a save, outside the transaction, so a wrong link is never saved.
  async prepare(input, id = null) {
    if (!id && !KINDS.includes(input.kind)) throw new Problem(400, "Choose the kind of the Well.");
    const link = (!id || input.link) && address(input.link);
    return { id, input, link, copy: link && (await this.read(link)) };
  }
  async change(organisation, work) {
    const file = this.store.organisationFile(organisation), record = await this.store.read(file), wells = work(outsideWells(record.data));
    await this.store.write(file, { ...record.data, wells: wells.length ? wells : undefined, updated: now() }, record.body, record); // undefined takes the property out of the file
  }
  async save(organisation, { id, input, link, copy }) {
    let saved;
    await this.change(organisation, (wells) => {
      const old = wells.find((well) => well.id === id);
      if (id && !old) throw new Problem(404, "This Well is deleted.");
      if (!id && wells.length >= MOST) throw new Problem(400, `An organisation has up to ${MOST} Wells of this kind.`);
      saved = { id: id || `w-${randomUUID().slice(0, 8)}`, kind: old?.kind || input.kind, title: title(input.title ?? old?.title), color: color(input.color || old?.color || "#5b7fa6") };
      return old ? wells.map((well) => (well === old ? saved : well)) : [...wells, saved];
    });
    if (link) await this.keep(saved.id, link, copy);
    return saved;
  }
  async keep(id, link, { text, ...copy }) {
    await this.links.set(id, link);
    this.copies.set(id, copy);
    await this.saved.set(id, text && JSON.stringify({ at: copy.at, text }));
  }
  // A deleted Well leaves each Leaf of its organisation too.
  async remove(organisation, id) {
    await this.change(organisation, (wells) => wells.filter((well) => well.id !== id));
    for (const { id: project, leaf } of (await this.store.list(organisation)).projects) {
      if (!leaf?.outside?.includes(id)) continue;
      const file = this.store.file(project, "project"), record = await this.store.read(file), outside = leaf.outside.filter((one) => one !== id);
      await this.store.write(file, { ...record.data, leaf: { ...leaf, outside }, updated: now() }, record.body, record);
    }
    await this.keep(id, null, {});
    this.copies.delete(id);
  }

  async copy(id) {
    let copy = this.copies.get(id);
    if (!copy) {
      const { at = 0, text } = JSON.parse((await this.saved.get(id)) || "{}");
      this.copies.set(id, copy = this.copies.get(id) || { at, tried: at, data: text ? readCalendar(text) : null, error: null });
    }
    const link = await this.links.get(id);
    if (!link) return { ...copy, error: "This device does not have the link of this calendar. Add the link in Settings → Wells." };
    if (Date.now() - copy.tried > (copy.error ? MINUTE : FRESH))
      copy.work ||= this.read(link).then(({ text, ...fresh }) => { Object.assign(copy, fresh); return this.saved.set(id, JSON.stringify({ at: copy.at, text })); })
        .catch((error) => Object.assign(copy, { error: error.message, tried: Date.now() })).finally(() => { copy.work = null; });
    // With an older copy, a slow network does not keep the person waiting.
    if (copy.work) await (copy.data ? Promise.race([copy.work, new Promise((done) => setTimeout(done, this.patience))]) : copy.work);
    return copy;
  }
  // The events of these calendars for the days from..to, on the clock of the person.
  async events(wells, { from, to, zone }) {
    const day = (value) => /^\d{4}-\d\d-\d\d$/.test(value || "") && !Number.isNaN(Date.parse(value)), days = (Date.parse(to) - Date.parse(from)) / DAY;
    if (!day(from) || !day(to) || !(days >= 0 && days <= LONGEST)) throw new Problem(400, `Ask for the events of up to ${LONGEST} days.`);
    try { new Intl.DateTimeFormat("en", { timeZone: zone || undefined }); } catch { throw new Problem(400, "This time zone is not known."); }
    const parts = await Promise.all(wells.map(async ({ id, title }) => {
      const copy = await this.copy(id), answer = { id, title, at: copy.at || null, error: copy.error, unread: copy.data?.unread || 0, reading: Boolean(copy.work) };
      try { return { answer, events: copy.data ? eventsBetween(copy.data, from, to, zone || "UTC").map((one) => ({ ...one, id: `${id} ${one.id}`, well: id })) : [] }; }
      catch (error) { return { answer: { ...answer, error: error.message }, events: [] }; }
    }));
    return { wells: parts.map((part) => part.answer), events: parts.flatMap((part) => part.events) };
  }
}
