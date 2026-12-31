import fs from "node:fs";
if (fs.existsSync("node_modules/esbuild")) {
  if (fs.existsSync("scripts/build-editor.mjs"))
    await import("./build-editor.mjs");
  if (fs.existsSync("scripts/build-sheets.mjs"))
    await import("./build-sheets.mjs");
  if (fs.existsSync("server/http/application.ts"))
    await import("./build-server.mjs");
}
// The check before a push (scripts/public-text.mjs). A hook that is already there stays.
const hook = ".git/hooks/pre-push";
if (fs.existsSync(".git/hooks") && fs.existsSync("scripts/pre-push") && !fs.existsSync(hook)) {
  fs.copyFileSync("scripts/pre-push", hook);
  fs.chmodSync(hook, 0o755);
}
