export class EventEmitter {
  #all = new Map();
  setMaxListeners() { return this; }
  on(name, run) { this.#all.set(name, [...(this.#all.get(name) || []), run]); return this; }
  off(name, run) { this.#all.set(name, (this.#all.get(name) || []).filter((one) => one !== run && one.run !== run)); return this; }
  once(name, run) { const one = (...values) => { this.off(name, one); run(...values); }; one.run = run; return this.on(name, one); }
  emit(name, ...values) { const all = this.#all.get(name) || []; for (const run of all) run(...values); return all.length > 0; }
}
