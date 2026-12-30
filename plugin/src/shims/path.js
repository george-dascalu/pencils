// node:path for the vault: "/" is the root of the vault, and it is also the current folder.
export const sep = "/";
export const isAbsolute = (value) => value.startsWith("/");
export function normalize(value) {
  const absolute = isAbsolute(value), out = [];
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && out.length && out.at(-1) !== "..") out.pop();
    else if (part !== ".." || !absolute) out.push(part);
  }
  return (absolute ? "/" : "") + out.join("/") + (value.endsWith("/") && out.length ? "/" : "") || ".";
}
export const join = (...parts) => normalize(parts.filter(Boolean).join("/") || ".");
export function resolve(...parts) {
  let full = "";
  for (const part of parts.reverse()) if (part && !isAbsolute(full)) full = full ? `${part}/${full}` : part;
  const clean = normalize("/" + full);
  return clean.length > 1 ? clean.replace(/\/$/, "") : clean;
}
export function dirname(value) {
  const clean = value.replace(/(.)\/+$/, "$1"), at = clean.lastIndexOf("/");
  return at < 0 ? "." : at === 0 ? "/" : clean.slice(0, at);
}
export function basename(value, suffix = "") {
  const name = value.replace(/\/+$/, "").split("/").at(-1);
  return suffix && name !== suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}
export function extname(value) {
  const name = basename(value), at = name.lastIndexOf(".");
  return at > 0 ? name.slice(at) : "";
}
export function relative(from, to) {
  const a = resolve(from).split("/").filter(Boolean), b = resolve(to).split("/").filter(Boolean);
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => ".."), ...b.slice(same)].join("/");
}
const path = { sep, isAbsolute, normalize, join, resolve, dirname, basename, extname, relative };
export default { ...path, posix: path };
