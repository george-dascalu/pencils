// @ts-check
import { boardDifference, applyBoardDelta } from "./board-delta.js";
import { BOARD_LIMITS } from "./board-limits.js";
// Equal whatever the order of their keys: the server lists a record's fields in its own order, and the
// same note sent and acknowledged was taken for a change, which a delete then made a conflict (F0.22-11).
const stable = (value) => JSON.stringify(value, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
const equal = (a, b) => stable(a) === stable(b);
const clone = (value) =>
  value === undefined ? undefined : structuredClone(value);

// Three-way merge: combine independent edits; ask only when both writers changed the same value.
export function merge(base, local, remote, path = "", conflicts = []) {
  if (equal(local, base)) return { value: clone(remote), conflicts };
  if (equal(remote, base) || equal(local, remote))
    return { value: clone(local), conflicts };
  if (
    Array.isArray(local) &&
    Array.isArray(remote) &&
    Array.isArray(base) &&
    [...base, ...local, ...remote].every((v) => v && typeof v.id === "string")
  ) {
    const maps = [base, local, remote].map(
      (a) => new Map(a.map((v) => [v.id, v])),
    );
    const common = new Set(
      base.map((v) => v.id).filter((id) => maps[1].has(id) && maps[2].has(id)),
    );
    const order = (list) =>
      list.map((v) => v.id).filter((id) => common.has(id));
    const originalOrder = order(base),
      localOrder = order(local),
      remoteOrder = order(remote);
    const localReordered = !equal(originalOrder, localOrder),
      remoteReordered = !equal(originalOrder, remoteOrder);
    if (localReordered && remoteReordered && !equal(localOrder, remoteOrder))
      conflicts.push({
        path: `${path}.$order`,
        base: originalOrder,
        local: localOrder,
        remote: remoteOrder,
      });
    const preferred =
      !localReordered && remoteReordered
        ? [...remote, ...local]
        : [...local, ...remote];
    const ids = new Set(preferred.map((v) => v.id)),
      value = [];
    for (const id of ids) {
      const result = merge(
        ...maps.map((m) => m.get(id)),
        `${path}[${id}]`,
        conflicts,
      ).value;
      if (result !== undefined) value.push(result);
    }
    return { value, conflicts };
  }
  if (
    [base, local, remote].every(
      (v) => v && typeof v === "object" && !Array.isArray(v),
    )
  ) {
    const value = {};
    for (const key of new Set([
      ...Object.keys(base),
      ...Object.keys(local),
      ...Object.keys(remote),
    ])) {
      if (["revision", "updated", "file"].includes(key)) {
        value[key] = remote[key];
        continue;
      }
      const result = merge(
        base[key],
        local[key],
        remote[key],
        path ? `${path}.${key}` : key,
        conflicts,
      ).value;
      if (result !== undefined) value[key] = result;
    }
    return { value, conflicts };
  }
  conflicts.push({ path, base, local, remote });
  return { value: clone(local), conflicts };
}

function pack(entry) {
  if (entry.packedBoard || !entry.url.includes("/boards/")) {
    const { running, promise, theirs, ...value } = entry; return value;
  }
  const { url, generation, error, blocked, signIn } = entry;
  const changes = boardDifference(entry.base, entry.local);
  const ids = new Set([...changes, ...(entry.delivery?.changes || [])].filter(c => c.id).map(c => c.id));
  const originals = Object.fromEntries(["nodes", "edges"].map(kind => [kind, entry.base[kind].filter(n => ids.has(n.id))]));
  return { url, generation, error, blocked, ...(signIn ? { signIn } : {}), ...(entry.conflict ? { conflict: { conflicts: entry.conflict.conflicts } } : {}), packedBoard: true, revision: entry.base.revision,
    changes, originals,
    delivery: entry.delivery && { generation: entry.delivery.generation,
      operationId: entry.delivery.operationId,
      changes: entry.delivery.changes || boardDifference(entry.delivery.base, entry.delivery.sent) } };
}
function compact(record, url) {
  if (url.includes("/boards/")) {
    const { operations, native, ...value } = record; return clone(value);
  }
  return clone(record);
}
// An open editor keeps its own copy of a record's values. When a merge takes another writer's value,
// the editor still shows the old one, and a later edit of it is an edit of that old value. old()
// gives enqueue (`shown`) the old values that an edit replaces; the queue then merges the edit from
// them. A mark is used one time: after it, the queue knows. watch() runs on each queue change: it
// takes the queue's marks while the page still shows the record from before the merge (took).
export function editorShown(sync, url) {
  const shown = {};
  const watch = () => {
    // The first value stays: a later merge starts from the saved record, not from this editor.
    for (const [key, value] of Object.entries(sync.entries.get(url)?.theirs || {})) if (!(key in shown)) shown[key] = value;
  };
  watch();
  return {
    watch,
    old(changes) {
      const old = {};
      for (const key of Object.keys(changes)) if (key in shown) { old[key] = shown[key]; delete shown[key]; }
      return old;
    },
  };
}
export class SaveQueue {
  constructor({ api, changed, saved }) {
    this.api = api;
    this.changed = changed;
    this.saved = saved;
    this.entries = new Map();
    this.deferred = new Map();
    this.namespace = "shared";
    this.client =
      sessionStorage.getItem("pencils:client") ||
      `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem("pencils:client", this.client);
    this.timer = setInterval(() => this.retry(), 4000);
    window.addEventListener("online", () => this.retry());
  }
  key() {
    return `pencils:pending:${this.namespace}:${this.client}`;
  }
  // The record with the edits that are on their way, for an editor that opens now. Where a merge took another writer's
  // value, it has the value that the marks say the page shows (took), so the next edit starts from what the person sees.
  // A save that waits for the person (a conflict or a refusal) has none.
  coming(url) {
    const entry = this.entries.get(url);
    return entry && !entry.conflict && !entry.blocked ? clone({ ...entry.local, ...entry.theirs }) : undefined;
  }
  load(namespace) {
    this.namespace = namespace;
    try {
      for (const entry of JSON.parse(
        localStorage.getItem(this.key()) || "[]",
      )) {
        entry.running = false;
        this.entries.set(entry.url, entry);
      }
      // Never replace this tab's draft with an abandoned tab's draft for the same file.
      const prefix = `pencils:pending:${namespace}:`;
      for (const key of Object.keys(localStorage))
        if (
          (key.startsWith(prefix) || key === `pencils:pending:${namespace}`) &&
          key !== this.key() &&
          !key.endsWith(":lease")
        ) {
          if (
            Date.now() - Number(localStorage.getItem(`${key}:lease`) || 0) <
            12000
          )
            continue;
          const remaining = [], taken = [], stored = localStorage.getItem(key) || "[]";
          for (const entry of JSON.parse(stored)) {
            if (this.entries.has(entry.url)) remaining.push(entry);
            else {
              entry.running = false;
              this.entries.set(entry.url, entry);
              taken.push(entry.url);
            }
          }
          if (remaining.length)
            localStorage.setItem(key, JSON.stringify(remaining));
          else localStorage.removeItem(key);
          // This tab stores what it takes now: a draft that waits for the person has no save that does it later.
          // The old copy goes first, as the storage can be too full for both. A tab that cannot store them leaves
          // them there for a later start: in two places, a finished draft would come back.
          this.persist();
          if (this.storageError) {
            localStorage.setItem(key, stored);
            for (const url of taken) this.entries.delete(url);
          }
        }
      localStorage.setItem(`${this.key()}:lease`, Date.now());
      this.leaseTimer ||= setInterval(() => {
        try {
          localStorage.setItem(`${this.key()}:lease`, Date.now());
        } catch {}
      }, 4000);
    } catch {
      /* Storage failures leave the server files untouched. */
    }
    for (const entry of this.entries.values()) {
      const oldLimit = entry.error?.match(/supports up to ([\d,]+) frames/i)?.[1];
      if (entry.url.includes("/boards/") && entry.blocked && !entry.conflict && oldLimit && Number(oldLimit.replaceAll(",", "")) < BOARD_LIMITS.frames) {
        // A newer release can accept a draft rejected only by the old cap.
        // The server still validates the complete draft on this fresh attempt.
        entry.blocked = false;
        entry.error = null;
        delete entry.delivery;
      }
    }
    this.signedIn();
  }
  // The session had ended (401), so the edit itself was not refused: after the sign-in it goes. At a
  // start, and when the person signed in again in another tab.
  signedIn() {
    for (const entry of this.entries.values()) {
      if (!entry.signIn) continue;
      entry.blocked = false;
      entry.error = null;
      delete entry.signIn;
    }
    this.changed();
    this.retry();
  }
  persist() {
    try {
      localStorage.setItem(
        this.key(),
        JSON.stringify(
          [...this.entries.values()].map(
            (entry) => pack(entry),
          ),
        ),
      );
      this.storageError = false;
    } catch {
      this.storageError = true;
    }
    this.changed();
  }
  enqueue(url, base, changes, { snapshot = false, delay = 0, shown = null } = {}) {
    const pending = this.entries.get(url);
    if (pending?.packedBoard) {
      // Hydrate against the displayed snapshot even if the server is offline.
      this.hydrate(pending, base);
    }
    let entry = this.entries.get(url);
    if (!entry) {
      entry = {
        url,
        base: compact(base, url),
        local: null,
        generation: 0,
      };
      entry.local = { ...entry.base };
      this.entries.set(url, entry);
    }
    // An edit of a value that a merge replaced is an edit of the value that the page showed: an
    // editor's own mark (`shown`), or this entry's, while the page waits for the merged save.
    for (const key of Object.keys(changes)) {
      // A waiting save can have a base with no such value (a table with no workbook, on the offline copy): then the page's record has it.
      const marks = [shown, entry.theirs, key in entry.base ? null : base].find((values) => values && key in values), old = marks?.[key];
      if (entry.theirs) delete entry.theirs[key];
      if (!marks) continue;
      // The edit moves onto the value that the queue holds: a part that only one of them changed stays.
      const moved = merge(old, changes[key], entry.local[key]);
      // Where they meet, the next merge with the file asks (from). It starts from the value that the queue
      // held, with the page's value in the parts that met.
      if (moved.conflicts.length) ((entry.old ||= {})[key] ||= []).push({ held: entry.local[key] ?? null, shown: merge(changes[key], old, entry.local[key]).value ?? null });
      // The page shows the edit, and the record gets the joined value.
      if (!equal(moved.value, changes[key])) (entry.theirs ||= {})[key] = changes[key] ?? null;
      changes = { ...changes, [key]: moved.value };
    }
    Object.assign(entry.local, snapshot ? changes : clone(changes));
    // A review that waits lists every value that both writers changed, also one edited meanwhile.
    if (entry.conflict?.remote && !url.includes("/boards/")) {
      entry.base = this.from(entry, entry.base);
      const again = merge(entry.base, entry.local, entry.conflict.remote);
      if (again.conflicts.length) entry.conflict.conflicts = again.conflicts;
      else {
        // The edit took the question away: the save goes on as a merge with no review.
        this.took(entry, again.value);
        entry.local = again.value;
        entry.base = entry.conflict.remote;
        entry.conflict = null;
      }
    }
    // Known rejected operations (including drafts from earlier app versions)
    // can be replaced. Never replace an operation with an uncertain delivery.
    if (entry.blocked) delete entry.delivery;
    entry.generation++;
    entry.error = null;
    entry.blocked = false;
    this.persist();
    if (delay > 0 && !this.storageError) return this.defer(entry, delay);
    const delayed=this.deferred.get(url);
    if(delayed){clearTimeout(delayed.timer);this.deferred.delete(url);const sent=this.run(entry);Promise.resolve(sent).then(delayed.resolve,delayed.resolve);return sent;}
    return this.run(entry);
  }
  defer(entry, delay) {
    let pending=this.deferred.get(entry.url);
    if(pending)clearTimeout(pending.timer);
    else{pending={started:Date.now()};pending.promise=new Promise(resolve=>{pending.resolve=resolve;});this.deferred.set(entry.url,pending);}
    // The queue can hold a new object for this draft: load() reads the stored drafts again.
    pending.timer=setTimeout(()=>{this.deferred.delete(entry.url);const held=this.entries.get(entry.url);Promise.resolve(held&&this.run(held)).then(pending.resolve,pending.resolve);},Math.max(0,Math.min(delay,1000-(Date.now()-pending.started))));
    return pending.promise;
  }
  run(entry) {
    if (entry.running) return entry.promise;
    if (this.deferred.has(entry.url)) return this.deferred.get(entry.url).promise;
    // Only the entry that the queue holds: a discarded one stays out, also when a newer entry has its URL.
    if (entry.conflict || this.entries.get(entry.url) !== entry) return;
    entry.running = true;
    entry.promise = this.perform(entry);
    return entry.promise;
  }
  hydrate(entry, remote) {
    const source = { ...remote };
    for (const kind of ["nodes", "edges"]) {
      const items = new Map((remote[kind] || []).map(n => [n.id, n]));
      for (const n of entry.originals?.[kind] || []) if (!items.has(n.id)) items.set(n.id, n);
      source[kind] = [...items.values()];
    }
    entry.base = applyBoardDelta(source, entry.changes, { guard: false, reverse: true });
    entry.base.revision = entry.revision;
    entry.local = applyBoardDelta(entry.base, entry.changes, { guard: false });
    if (entry.delivery) {
      entry.delivery.base = entry.base;
      entry.delivery.sent = applyBoardDelta(entry.base, entry.delivery.changes, { guard: false });
    }
    if (entry.conflict) entry.conflict.remote = remote;
    delete entry.packedBoard; delete entry.changes; delete entry.originals;
  }
  // A refusal does not go away by itself: no retry. After an ended session, none until the person has
  // signed in and the page has started again.
  refused(entry, error) {
    if (!error.status || error.status >= 500 || error.status === 429) return false;
    entry.blocked = true;
    if (error.status === 401) entry.signIn = true;
    else delete entry.signIn;
    return true;
  }
  async perform(entry) {
    // A draft that the user discards while a request is in flight: the queue can hold a newer entry for this URL.
    const gone = () => this.entries.get(entry.url) !== entry;
    if (entry.packedBoard) {
      try {
        const remote = compact(await this.api(entry.url), entry.url);
        if (gone()) return;
        if (entry.packedBoard) this.hydrate(entry, remote);
      } catch (error) { entry.error = error.message; this.refused(entry, error); entry.running = false; this.persist(); return; }
    }
    const isBoard = entry.url.includes("/boards/");
    if (entry.old) {
      // The server would accept this edit: its revision is the latest. Ask here instead.
      let latest = entry.base;
      // The record of a table document can come with no workbook: then the file says what it holds.
      if (Object.keys(entry.old).some((key) => latest[key] === undefined)) {
        try { latest = compact(await this.api(entry.url), entry.url); }
        catch (error) { entry.error = error.message; this.refused(entry, error); entry.running = false; this.persist(); return; }
        if (gone()) return;
      }
      const from = this.from(entry, entry.base), result = merge(from, entry.local, latest);
      if (result.conflicts.length) {
        entry.conflict = { remote: latest, conflicts: result.conflicts };
        entry.error = "Another editor changed this.";
        entry.base = from;
        entry.running = false;
      } else {
        this.took(entry, result.value);
        entry.local = result.value;
        entry.base = latest;
      }
      // The page hears of the review, or of its marks, before the save can end.
      this.persist();
      if (entry.conflict) return;
    }
    // Retain the exact in-flight operation until its acknowledgement arrives.
    // New edits stay in local while a lost acknowledgement is retried idempotently.
    if (isBoard && !entry.delivery) {
      entry.delivery = {
        generation: entry.generation,
        sent: { ...entry.local },
        base: entry.base,
        operationId: `op-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      };
      entry.delivery.changes = boardDifference(entry.delivery.base, entry.delivery.sent);
      this.persist();
    }
    if (isBoard && !entry.delivery.changes) entry.delivery.changes = boardDifference(entry.delivery.base, entry.delivery.sent);
    const { generation, sent, base, operationId } = entry.delivery || {
      generation: entry.generation,
      sent: clone(entry.local),
      base: entry.base,
    };
    try {
      let result = await this.api(entry.url, {
        method: "PATCH",
        body: {
          ...(isBoard ? { changes: entry.delivery.changes, client: this.client, operationId, response: "delta" } : sent),
          revision: base.revision,
        },
      });
      if (isBoard && result.type === "board-ack-v1") {
        if (result.operationId !== operationId || result.baseRevision !== base.revision)
          throw new Error("The board save acknowledgement did not match. Your draft is retained for retry.");
        result = { ...applyBoardDelta(base, result.changes, { guard: false }),
          revision: result.revision, updated: result.updated, file: result.file, folder: result.folder, operations: result.operations };
      }
      // The file has the discarded draft: the page gets the file's record, and a newer entry stays as it is.
      if (gone()) { if (!this.entries.has(entry.url)) this.saved(entry.url, result); return; }
      delete entry.delivery;
      if (generation === entry.generation) {
        this.entries.delete(entry.url);
        this.saved(entry.url, result, entry.theirs);
      } else {
        const remote = compact(result, entry.url), edited = Object.keys(entry.old || {}), from = this.from(entry, sent),
          merged = merge(from, entry.local, remote);
        // Only for the values that the page edited from an old one: the answer's other values are this page's own save.
        this.took(entry, { ...entry.local, ...Object.fromEntries(edited.map((key) => [key, merged.value[key]])) });
        // Open editors copy these marks now: the queue drops its own when the page has the record.
        this.changed();
        entry.local = merged.value;
        if (merged.conflicts.length) {
          entry.conflict = { remote, conflicts: merged.conflicts };
          entry.base = { ...from, revision: remote.revision };
        } else entry.base = remote;
        delete entry.operationId;
        this.saved(entry.url, entry.local, entry.theirs);
        // The page now shows this record: only an editor that was open before keeps the old values.
        delete entry.theirs;
      }
      entry.error = null;
    } catch (error) {
      if (gone()) return;
      entry.error = error.message;
      if (error.status === 409) {
        delete entry.delivery;
        try {
          const remote = compact(await this.api(entry.url), entry.url);
          if (gone()) return;
          const from = this.from(entry, entry.base), result = merge(from, entry.local, remote);
          if (result.conflicts.length) {
            entry.conflict = { remote, conflicts: result.conflicts };
            entry.base = from;
          } else {
            this.took(entry, result.value);
            entry.base = remote;
            delete entry.operationId;
            entry.local = result.value;
            entry.error = null;
          }
        } catch (readError) {
          entry.error = readError.message;
        }
      } else if (this.refused(entry, error)) {
        // A rejected validation did not commit. Rebuild its operation from the
        // corrected draft; uncertain/lost acknowledgements must retain theirs.
        if ([400, 413, 422].includes(error.status)) {
          delete entry.delivery;
          if (generation !== entry.generation) {
            entry.blocked = false;
            entry.error = null;
          }
        }
      }
    } finally {
      entry.running = false;
      this.persist();
    }
    if (
      !gone() &&
      !entry.error &&
      !entry.conflict &&
      !entry.blocked
    )
      return this.run(entry);
  }
  // What the page shows where a merge takes another writer's value (editorShown, enqueue).
  took(entry, value) {
    if (entry.url.includes("/boards/")) return;
    entry.theirs ||= {};
    for (const key of Object.keys({ ...entry.local, ...value }))
      if (!(key in entry.theirs) && !equal(value[key], entry.local[key])) entry.theirs[key] = entry.local[key] ?? null;
  }
  // For a save that waits for the person. The page shows `record`, which can be newer than this entry's, under the edits of
  // the person. What the person did not change is the record's from now, in the draft and in its base, so the next edit
  // starts from what the page shows. No file has the revision of this base: the next save reads the file and merges again,
  // so a record that was not the newest (an offline copy, a late answer) replaces nothing.
  catchUp(entry, record) {
    const from = this.from(entry, entry.base), field = (conflict) => conflict.path.split(/[.[]/)[0];
    let { value, conflicts } = merge(from, entry.local, record);
    // The file can be back at the value from before the edit, or have the edit. That answers no question: the field stays as
    // the person saw it. The new revision makes the save read the file again after the answer.
    const gone = (entry.conflict?.conflicts || []).map(field).filter((key) => !conflicts.some((conflict) => field(conflict) === key));
    if (gone.length) {
      record = { ...record, ...Object.fromEntries(gone.map((key) => [key, entry.conflict.remote[key]])), revision: "waits" };
      ({ value, conflicts } = merge(from, entry.local, record));
    }
    entry.base = { ...merge(entry.local, from, record).value, revision: "waits" };
    entry.local = value;
    if (entry.conflict) entry.conflict = { remote: clone(record), conflicts };
  }
  // The base of a merge with the file. Where an edit met another writer's value (enqueue), it is the
  // value that the page showed; the rest of that key stays the record's, so the page's own parts hold.
  from(entry, base) {
    if (!entry.old) return base;
    const from = { ...base };
    for (const [key, edits] of Object.entries(entry.old))
      from[key] = edits.reduce((value, { held, shown }) => merge(held, value, shown).value, base[key] ?? null);
    delete entry.old;
    return from;
  }
  async resolve(url, choice) {
    const entry = this.entries.get(url);
    if (!entry?.conflict) return;
    if (entry.packedBoard) this.hydrate(entry, compact(await this.api(url), url));
    const remote = entry.conflict.remote;
    const local =
      choice === "local"
        ? merge(entry.base, entry.local, remote).value
        : merge(entry.base, remote, entry.local).value;
    this.took(entry, local);
    entry.local = local;
    entry.base = remote;
    delete entry.operationId;
    delete entry.delivery;
    entry.conflict = null;
    entry.error = null;
    entry.blocked = false;
    entry.generation++;
    this.persist();
    return this.run(entry);
  }
  discard(url) {
    const pending=this.deferred.get(url);if(pending){clearTimeout(pending.timer);this.deferred.delete(url);pending.resolve();}
    const entry = this.entries.get(url);
    this.entries.delete(url);
    // The page showed the draft: give it the record that the file had.
    if (entry?.base && !url.includes("/boards/")) this.saved(url, entry.conflict?.remote || entry.base);
    this.persist();
  }
  retry() {
    for (const entry of this.entries.values())
      if (!entry.running && !entry.conflict && !entry.blocked) this.run(entry);
  }
}
