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
  const { url, generation, error, blocked } = entry;
  const changes = boardDifference(entry.base, entry.local);
  const ids = new Set([...changes, ...(entry.delivery?.changes || [])].filter(c => c.id).map(c => c.id));
  const originals = Object.fromEntries(["nodes", "edges"].map(kind => [kind, entry.base[kind].filter(n => ids.has(n.id))]));
  return { url, generation, error, blocked, ...(entry.conflict ? { conflict: { conflicts: entry.conflict.conflicts } } : {}), packedBoard: true, revision: entry.base.revision,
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
// An open editor keeps its own copy of a record's values. When a save merges in another writer's
// value, the editor still shows the old one, and a later edit of it is an edit of that old value.
// base() gives such an edit the value and the revision that the editor showed, so the server refuses
// the save and the merge asks. watch() runs on each queue change.
export function editorBase(sync, url) {
  const shown = {}, sent = new Set();
  let theirs = null;
  return {
    watch() {
      const entry = sync.entries.get(url);
      if (entry) { theirs = entry.theirs || theirs; return; }
      // The save is in the file: the editor shows what it sent, and still not what the merge took.
      for (const key of sent) delete shown[key];
      sent.clear();
      for (const key of Object.keys(theirs || {})) if (!(key in shown)) shown[key] = theirs[key];
      theirs = null;
    },
    base(fresh, changes) {
      const keys = Object.keys(changes);
      for (const key of keys) sent.add(key);
      const old = keys.filter((key) => key in shown);
      return old.length ? { ...fresh, ...Object.fromEntries(old.map((key) => [key, shown[key]])), revision: shown.revision } : fresh;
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
          const remaining = [];
          for (const entry of JSON.parse(localStorage.getItem(key) || "[]")) {
            if (this.entries.has(entry.url)) remaining.push(entry);
            else {
              entry.running = false;
              this.entries.set(entry.url, entry);
            }
          }
          if (remaining.length)
            localStorage.setItem(key, JSON.stringify(remaining));
          else localStorage.removeItem(key);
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
  enqueue(url, base, changes, { snapshot = false, delay = 0 } = {}) {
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
    Object.assign(entry.local, snapshot ? changes : clone(changes));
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
    pending.timer=setTimeout(()=>{this.deferred.delete(entry.url);Promise.resolve(this.run(entry)).then(pending.resolve,pending.resolve);},Math.max(0,Math.min(delay,1000-(Date.now()-pending.started))));
    return pending.promise;
  }
  run(entry) {
    if (entry.running) return entry.promise;
    if (this.deferred.has(entry.url)) return this.deferred.get(entry.url).promise;
    if (entry.conflict || !this.entries.has(entry.url)) return;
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
  async perform(entry) {
    if (entry.packedBoard) {
      try {
        const remote = compact(await this.api(entry.url), entry.url);
        if (entry.packedBoard) this.hydrate(entry, remote);
      } catch (error) { entry.error = error.message; entry.running = false; this.persist(); return; }
    }
    const isBoard = entry.url.includes("/boards/");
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
      delete entry.delivery;
      if (generation === entry.generation) {
        this.entries.delete(entry.url);
        this.saved(entry.url, result);
      } else {
        const remote = compact(result, entry.url),
          merged = merge(sent, entry.local, remote);
        entry.local = merged.value;
        if (merged.conflicts.length) {
          entry.conflict = { remote, conflicts: merged.conflicts };
          entry.base = { ...sent, revision: remote.revision };
        } else entry.base = remote;
        delete entry.operationId;
        this.saved(entry.url, entry.local);
      }
      entry.error = null;
    } catch (error) {
      entry.error = error.message;
      if (error.status === 409) {
        delete entry.delivery;
        try {
          const remote = compact(await this.api(entry.url), entry.url),
            result = merge(entry.base, entry.local, remote);
          if (result.conflicts.length)
            entry.conflict = { remote, conflicts: result.conflicts };
          else {
            // What this page shows where the merge takes the other writer's value (editorBase).
            if (!isBoard) {
              entry.theirs ||= {};
              for (const key of Object.keys({ ...entry.local, ...result.value }))
                if (!(key in entry.theirs) && !equal(result.value[key], entry.local[key])) entry.theirs[key] = entry.local[key];
            }
            entry.base = remote;
            delete entry.operationId;
            entry.local = result.value;
            entry.error = null;
          }
        } catch (readError) {
          entry.error = readError.message;
        }
      } else if (error.status && error.status < 500 && error.status !== 429) {
        entry.blocked = true;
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
      this.entries.has(entry.url) &&
      !entry.error &&
      !entry.conflict &&
      !entry.blocked
    )
      return this.run(entry);
  }
  async resolve(url, choice) {
    const entry = this.entries.get(url);
    if (!entry?.conflict) return;
    if (entry.packedBoard) this.hydrate(entry, compact(await this.api(url), url));
    const remote = entry.conflict.remote;
    entry.local =
      choice === "local"
        ? merge(entry.base, entry.local, remote).value
        : merge(entry.base, remote, entry.local).value;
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
    this.entries.delete(url);
    this.persist();
  }
  retry() {
    for (const entry of this.entries.values())
      if (!entry.running && !entry.conflict && !entry.blocked) this.run(entry);
  }
}
