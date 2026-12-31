// The repository is public: audit results and titles from the vault must not reach origin.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const script = path.join(repo, "scripts/public-text.mjs");
// Invented titles.
const SECRET = "Order the purple walrus saddles", KNOWN = "Plan the seeded demo launch";

// No variable of the caller may lead git or the script to this repository or its vault.
const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_|^VAULT_PATH$|^PUBLIC_TEXT_OK$/.test(name)));
Object.assign(clean, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });

const write = (root, name, text) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: clean, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const commit = (root, files) => {
  for (const [name, text] of Object.entries(files)) write(root, name, text);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "change");
  return git(root, "rev-parse", "HEAD");
};

// A bare origin, a clone of it, and a vault with one private title and one title the code has too.
function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pencils-public-text-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const origin = path.join(tmp, "origin.git"), work = path.join(tmp, "work"), vault = path.join(tmp, "vault");
  git(tmp, "init", "-q", "--bare", "-b", "main", origin);
  git(tmp, "clone", "-q", origin, work);
  commit(work, { "seed.js": `export const title = "${KNOWN}";\n`, ".gitignore": "vault/\n" });
  git(work, "push", "-q", "origin", "HEAD:main");
  git(work, "fetch", "-q");
  write(vault, "Projects/a.md", `---\ntitle: "${SECRET}"\n---\nbody\n`);
  write(vault, "Projects/b.md", `---\nname: ${KNOWN}\n---\n`);
  write(vault, "Projects/c.md", "---\ntitle: Too short\n---\n");
  write(vault, ".history/d.md", "---\ntitle: Old hidden history title\n---\n");
  const run = (args = [], env = {}, cwd = work) => spawnSync(process.execPath, [script, ...args], { cwd, env: { ...clean, VAULT_PATH: vault, ...env }, encoding: "utf8" });
  return { tmp, origin, work, vault, run };
}
const passes = (result) => assert.equal(result.status, 0, result.stderr);
const stops = (result, ...words) => {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  for (const word of words) assert.ok(result.stderr.includes(word), `"${word}" in: ${result.stderr}`);
};

test("an added picture or raw result under reports/ stops; notes and scripts pass", (t) => {
  const { work, run } = setup(t);
  commit(work, { "reports/a.md": "notes\n", "reports/a/run.mjs": "1\n", "public/icon.png": "x" });
  passes(run());
  const sha = commit(work, { "reports/a/shot.png": "\0png", "reports/a/raw.json": "{}" });
  stops(run(), "reports/a/shot.png", "reports/a/raw.json", sha.slice(0, 7), "PUBLIC_TEXT_OK=1");
});

test("a vault title in an added line stops, without regard to case and spaces", (t) => {
  const { work, run } = setup(t);
  commit(work, { "a.txt": "Too short\nOld hidden history title\n" });
  passes(run());
  commit(work, { "notes with space.md": "- ORDER the   purple\twalrus saddles today\n" });
  stops(run(), "notes with space.md", SECRET);
});

test("a title that a later commit deletes again still stops", (t) => {
  const { work, run } = setup(t);
  const sha = commit(work, { "a.txt": `${SECRET}\n`, "reports/x.csv": "1\n" });
  fs.rmSync(path.join(work, "reports/x.csv"));
  commit(work, { "a.txt": "gone\n" });
  stops(run(), "a.txt", "reports/x.csv", sha.slice(0, 7));
});

test("a title that origin's main already has is not reported", (t) => {
  const { work, run } = setup(t);
  commit(work, { "copy.js": `const demo = "${KNOWN}";\n` });
  passes(run());
});

test("what comes from origin through a merge is not reported; a merge's own lines are", (t) => {
  const { tmp, origin, work, vault, run } = setup(t);
  commit(work, { "mine.txt": "mine\n" });
  const other = path.join(tmp, "other");
  git(tmp, "clone", "-q", origin, other);
  commit(other, { "theirs.txt": `${SECRET}\n`, "reports/theirs.png": "x" });
  git(other, "push", "-q");
  git(work, "fetch", "-q");
  git(work, "merge", "-q", "--no-edit", "origin/main");
  passes(run());
  git(work, "reset", "-q", "--hard", "HEAD^");
  git(work, "merge", "-q", "--no-commit", "origin/main");
  // origin now holds the first title, so this needs a title that origin does not have.
  write(vault, "Projects/e.md", "---\ntitle: Paint the seven green kettles\n---\n");
  commit(work, { "mine.txt": "mine\nPaint the seven green kettles\n" });
  stops(run(), "mine.txt");
});

test("HEAD includes uncommitted and new files; ignored files and named commits do not", (t) => {
  const { work, run } = setup(t);
  write(work, "vault/private.md", SECRET);
  write(work, "new.txt", `${SECRET}\n`);
  write(work, "reports/new.png", "x");
  write(work, "seed.js", `// ${SECRET}\n`);
  stops(run(), "new.txt (not committed)", "reports/new.png (not committed)", "seed.js (not committed)");
  passes(run([git(work, "rev-parse", "HEAD")]));
});

test("a branch that is pushed for the first time is checked from where it leaves origin", (t) => {
  const { work, run } = setup(t);
  git(work, "switch", "-qc", "feature");
  const sha = commit(work, { "a.txt": `${SECRET}\n` });
  git(work, "switch", "-q", "main");
  passes(run());
  stops(run([sha]), "a.txt");
});

test("without a vault only the file check runs, and one line says so", (t) => {
  const { tmp, work, run } = setup(t);
  commit(work, { "a.txt": `${SECRET}\n` });
  const none = { VAULT_PATH: path.join(tmp, "none") };
  const result = run([], none);
  passes(result);
  assert.match(result.stderr, /^.*no vault titles.*\n$/i);
  commit(work, { "reports/a.png": "x" });
  stops(run([], none), "reports/a.png");
});

test("PUBLIC_TEXT_OK=1 warns and passes", (t) => {
  const { work, run } = setup(t);
  commit(work, { "a.txt": `${SECRET}\n` });
  const result = run([], { PUBLIC_TEXT_OK: "1" });
  passes(result);
  assert.match(result.stderr, /PUBLIC_TEXT_OK/);
  assert.ok(result.stderr.includes("a.txt"));
});

test("a worktree uses the vault of the main checkout", (t) => {
  const { tmp, work, vault, run } = setup(t);
  fs.cpSync(vault, path.join(work, "vault"), { recursive: true });
  const tree = path.join(tmp, "tree");
  git(work, "worktree", "add", "-qb", "side", tree);
  commit(tree, { "a.txt": `${SECRET}\n` });
  stops(run([], { VAULT_PATH: "" }, tree), "a.txt");
});

test("the pre-push hook uses the main checkout's script, and lets a push pass without it", (t) => {
  const { tmp, work, vault } = setup(t);
  fs.copyFileSync(path.join(repo, "scripts/pre-push"), path.join(work, ".git/hooks/pre-push"));
  fs.chmodSync(path.join(work, ".git/hooks/pre-push"), 0o755);
  const tree = path.join(tmp, "tree");
  git(work, "worktree", "add", "-qb", "side", tree);
  const push = (...refs) => spawnSync("git", ["push", "-q", "origin", ...refs], { cwd: tree, env: { ...clean, VAULT_PATH: vault }, encoding: "utf8" });
  commit(tree, { "a.txt": "fine\n" });
  passes(push("side:first"));
  // The main checkout gets the script; the worktree's branch does not have it.
  fs.mkdirSync(path.join(work, "scripts"));
  fs.copyFileSync(script, path.join(work, "scripts/public-text.mjs"));
  fs.symlinkSync(path.join(repo, "node_modules"), path.join(work, "node_modules"));
  commit(tree, { "a.txt": `${SECRET}\n` });
  assert.notEqual(push("side").status, 0);
  // A deletion has no commit to check.
  passes(push(":first"));
});

test("an install adds the hook once, and does nothing without a .git folder", (t) => {
  const { tmp } = setup(t);
  const root = path.join(tmp, "install"), hook = path.join(root, ".git/hooks/pre-push");
  const install = () => execFileSync(process.execPath, [path.join(repo, "scripts/postinstall.mjs")], { cwd: root });
  write(root, "scripts/pre-push", "#!/bin/sh\n");
  install();
  assert.ok(!fs.existsSync(path.join(root, ".git")));
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  install();
  assert.ok(fs.statSync(hook).mode & 0o111);
  fs.writeFileSync(hook, "my own hook\n");
  install();
  assert.equal(fs.readFileSync(hook, "utf8"), "my own hook\n");
});

test("a title that is wrapped over two added lines stops", (t) => {
  const { work, run } = setup(t);
  commit(work, { "a.md": "Order the purple\nwalrus saddles\n" });
  stops(run(), "a.md", SECRET);
});

test("git's colour setting does not hide uncommitted lines", (t) => {
  const { work, run } = setup(t);
  git(work, "config", "color.ui", "always");
  write(work, "seed.js", `// ${SECRET}\n`);
  stops(run(), "seed.js (not committed)");
});

test("a note with a byte order mark or a title over two lines still gives its title", (t) => {
  const { work, vault, run } = setup(t);
  write(vault, "bom.md", "\uFEFF---\ntitle: Paint the seven green kettles\n---\n");
  write(vault, "folded.md", "---\ntitle: >-\n  Count the quiet\n  river stones\n---\n");
  commit(work, { "a.txt": "paint the seven green kettles\n", "b.txt": "count the quiet river stones\n" });
  stops(run(), "a.txt", "b.txt");
});
