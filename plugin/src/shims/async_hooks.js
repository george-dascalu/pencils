// One active run at a time, as the store's queue gives. A write from outside the run, made while the run
// waits, sees the run's value also. The real AsyncLocalStorage keeps the two apart (journal.js, foreign()).
export class AsyncLocalStorage {
  #value;
  getStore() { return this.#value; }
  async run(value, work) { this.#value = value; try { return await work(); } finally { this.#value = undefined; } }
}
