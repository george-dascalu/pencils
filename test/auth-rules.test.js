import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import { Auth } from "../server/auth.js";
import { createServer } from "../server/index.js";

const password = "fixture-admin-password";
const right = { username: "admin", password };
const wrong = { username: "admin", password: "fixture-wrong-password" };
const limited = { status: 429, message: "Too many tries to sign in. Try again in 15 minutes." };

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pencils-auth-rules-"));
  const store = new Store(root);
  await store.init();
  t.after(async () => {
    store.close();
    await store.queue;
    await fs.rm(root, { recursive: true, force: true });
  });
  const auth = new Auth(store, true);
  await auth.save({ ...right, admin: true, organisations: {} });
  return { store, auth };
}
const fail = async (auth, address, times) => {
  for (let i = 0; i < times; i++) await assert.rejects(auth.login(wrong, address), { status: 401 });
};

test("ten wrong passwords block that address, and no other, even with the right password", async (t) => {
  const { auth } = await fixture(t);
  await fail(auth, "203.0.113.5", 10);
  await assert.rejects(auth.login(wrong, "203.0.113.5"), limited);
  await assert.rejects(auth.login(right, "203.0.113.5"), limited);
  await fail(auth, "203.0.113.6", 1);
  assert.equal((await auth.login(right, "203.0.113.6")).user.username, "admin");
});

test("a correct sign-in clears the count of wrong passwords", async (t) => {
  const { auth } = await fixture(t);
  await fail(auth, "203.0.113.5", 9);
  await auth.login(right, "203.0.113.5");
  await fail(auth, "203.0.113.5", 10);
  await assert.rejects(auth.login(wrong, "203.0.113.5"), limited);
});

test("the sign-in block ends after 15 minutes", async (t) => {
  const { auth } = await fixture(t);
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.after(() => mock.timers.reset());
  await fail(auth, "203.0.113.5", 10);
  mock.timers.tick(15 * 60_000 - 1);
  await assert.rejects(auth.login(right, "203.0.113.5"), limited);
  mock.timers.tick(1);
  assert.equal((await auth.login(right, "203.0.113.5")).user.username, "admin");
});

test("a session stops after 12 hours", async (t) => {
  const { auth } = await fixture(t);
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.after(() => mock.timers.reset());
  const { token } = await auth.login(right, "203.0.113.5");
  const request = { headers: { cookie: `pencils_session=${token}` } };
  mock.timers.tick(12 * 60 * 60_000);
  assert.equal((await auth.user(request))?.username, "admin");
  mock.timers.tick(1);
  assert.equal(await auth.user(request), null);
});

test("after sign out the old session cookie gets no access", async (t) => {
  const { store, auth } = await fixture(t);
  const server = createServer(store, { auth });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const signIn = async () => (await fetch(base + "/api/session", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(right),
  })).headers.get("set-cookie").split(";")[0];
  const status = async (cookie) => (await fetch(base + "/api/projects", { headers: { Cookie: cookie } })).status;
  const cookie = await signIn(), other = await signIn();
  assert.equal(await status(cookie), 200);
  const out = await fetch(base + "/api/session", {
    method: "DELETE", headers: { "Content-Type": "application/json", Cookie: cookie }, body: "{}",
  });
  assert.equal(out.status, 200);
  assert.match(out.headers.get("set-cookie"), /^pencils_session=;.*Max-Age=0/);
  assert.equal(await status(cookie), 401);
  assert.equal(await status(other), 200, "Sign out ends only its own session");
});

test("the last administrator cannot stop being an administrator", async (t) => {
  const { auth } = await fixture(t);
  const demote = { username: "admin", admin: false, organisations: {} };
  await assert.rejects(auth.save(demote), { status: 400, message: "Keep at least one administrator." });
  assert.equal((await auth.accounts())[0].admin, true);
  await auth.save({ username: "second", password, admin: true, organisations: {} });
  assert.equal((await auth.save(demote)).admin, false);
});
