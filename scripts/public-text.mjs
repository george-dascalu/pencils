// The GitHub repository is public. This check stops evidence files and titles from the owner's vault
// before they reach it. It reads each commit that origin does not have, one by one, because a later
// commit that deletes a file does not take it out of the history. The release, the pre-push hook
// (scripts/pre-push) and a person run it.
// Usage: node scripts/public-text.mjs [revision...]   (HEAD by default, with the uncommitted files)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

// shortcut: a file over 5 MB gets no text check; read it in parts if such a file must hold text.
const LARGE = 5 * 1024 * 1024;
const plain = (text) => text.toLowerCase().replace(/\s+/g, " ").trim();

// Titles of 3 words and 12 characters or more. A shorter title is too often an ordinary phrase.
function vaultTitles(folder, titles = new Map()) {
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const entry of entries) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith(".")) vaultTitles(file, titles);
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    let values;
    try { const data = parse(front); values = [data?.title, data?.name]; }
    // Front matter that is not valid YAML still gives its one-line titles.
    catch { values = [...front.matchAll(/^(?:title|name):(.*)$/gm)].map((match) => match[1].trim().replace(/^(["'])(.*)\1$/, "$2")); }
    for (const value of values) {
      const title = plain(String(value ?? ""));
      if (title.length >= 12 && title.split(" ").length >= 3) titles.set(title, String(value).trim());
    }
  }
  return titles;
}

export function publicText(root, revisions = ["HEAD"], env = process.env) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  const list = (...args) => git(...args).split("\0").filter(Boolean);
  const vault = env.VAULT_PATH || path.join(path.dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir").trim()), "vault");
  const titles = vaultTitles(path.resolve(root, vault));
  if (!titles.size) console.warn(`public-text: no vault titles in ${vault}, so only the files under reports/ are checked.`);
  const known = new Map();
  const onOrigin = (title) => {
    if (!known.has(title)) {
      try { git("grep", "-q", "-i", "-F", "-e", title, "origin/main"); known.set(title, true); } catch { known.set(title, false); }
    }
    return known.get(title);
  };
  const problems = new Set();
  // added() gives the new text of one file, a string for each block of lines, so that a title that
  // wraps over two lines is found.
  const check = (file, where, isNew, added) => {
    if (isNew && file.startsWith("reports/") && !/\.(md|mjs)$/.test(file))
      problems.add(`${file} (${where}): an evidence file. Only .md and .mjs files go into reports/.`);
    if (!titles.size) return;
    for (const block of added().map(plain))
      for (const [title, shown] of titles)
        if (block.includes(title) && !onOrigin(title)) problems.add(`${file} (${where}): holds the vault title "${shown}".`);
  };
  // The blocks of added lines in a patch. A merge has one column for each parent, and "+" in all of
  // them means that no parent has the line, so content from origin does not count.
  const addedBlocks = (patch, parents = 1) => {
    const mark = "+".repeat(parents), blocks = [[]];
    let hunk = false;
    for (const line of patch.split("\n")) {
      if (line.startsWith("@@")) hunk = true;
      if (hunk && line.startsWith(mark)) blocks.at(-1).push(line.slice(parents));
      else blocks.push([]);
    }
    return blocks.filter((block) => block.length).map((block) => block.join(" "));
  };
  const small = (object) => Number(git("cat-file", "-s", object)) <= LARGE;
  for (const row of git("log", "--format=%H %P", ...revisions, "--not", "--remotes=origin", "--").split("\n").filter(Boolean)) {
    const [sha, ...parents] = row.split(" ");
    // -c lists, for a merge, only the files that differ from every parent.
    const names = list("diff-tree", "-r", "-c", "--root", "--no-renames", "--no-commit-id", "--name-status", "-z", sha);
    for (let i = 0; i < names.length; i += 2) {
      const [status, file] = [names[i], names[i + 1]];
      if (/^D+$/.test(status)) continue;
      check(file, `commit ${sha.slice(0, 7)}`, /^A+$/.test(status), () => !small(`${sha}:${file}`) ? []
        : addedBlocks(git("diff-tree", "-p", "--cc", "--root", "--no-commit-id", "--no-ext-diff", "--no-textconv", "-U0", sha, "--", `:(literal)${file}`), parents.length || 1));
    }
  }
  if (revisions.includes("HEAD")) {
    const readable = (file) => { const stat = fs.lstatSync(path.join(root, file)); return stat.isFile() && stat.size <= LARGE; };
    const names = list("diff", "--name-status", "--no-renames", "-z", "HEAD");
    for (let i = 0; i < names.length; i += 2) {
      const [status, file] = [names[i], names[i + 1]];
      if (status === "D") continue;
      check(file, "not committed", status === "A", () => !fs.existsSync(path.join(root, file)) || !readable(file) ? []
        : addedBlocks(git("diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U0", "HEAD", "--", `:(literal)${file}`)));
    }
    for (const file of list("ls-files", "-o", "--exclude-standard", "-z")) {
      check(file, "not committed", true, () => {
        const text = readable(file) ? fs.readFileSync(path.join(root, file), "utf8") : "";
        return text.includes("\0") ? [] : [text];
      });
    }
  }
  if (!problems.size) return;
  const found = [...problems].map((problem) => `  ${problem}`).join("\n");
  if (env.PUBLIC_TEXT_OK === "1") return console.warn(`public-text: PUBLIC_TEXT_OK=1, so these pass:\n${found}`);
  throw new Error(`public-text: stopped. The repository is public, and these would become public:\n${found}\nRemove them from the files and from the commits: a later commit that deletes them is not enough.\nIf the text is not private, run the same command again with PUBLIC_TEXT_OK=1.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  try { publicText(root, process.argv.length > 2 ? process.argv.slice(2) : ["HEAD"]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
