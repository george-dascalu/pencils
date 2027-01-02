import { documentCounts } from './document-performance.js';
// The name of the file of a card or a document, without its end (server/names.js).
const fileName = (record) => (record.on_disk || record.file || record.id).split("/").pop().replace(/\.md$/i, "");
const plain = (name) => name.normalize("NFC").toLocaleLowerCase();
// A link has this name, so Obsidian opens it too, and the store gives the link a new name of the file. There is no folder in it.
export function documentReference(record) {
  const name = fileName(record);
  return /[#^|[\]]/.test(name) ? record.id : name;
}

// `tasks`: with a card of this file name, the link belongs to the card, as in Obsidian, and not to a document with this title.
export function resolveDocument(reference, documents, tasks = []) {
  const ref = reference.split("|")[0].split("#")[0].replace(/\.md$/i, "").replace(/^\.\//, "");
  if (!ref) return null;
  const exact = documents.find(d => d.id === ref.split("/").pop());
  if (exact) return exact;
  const name = plain(ref.split("/").pop()), file = documents.find(d => plain(fileName(d)) === name);
  if (file) return file;
  if (tasks.some(t => plain(fileName(t)) === name)) return null;
  const matches = documents.filter(d => d.id.toLocaleLowerCase() === name ||
    plain(d.title) === name || (d.aliases || []).some(a => plain(a) === name));
  return matches.length === 1 ? matches[0] : null;
}

// The path of a Markdown link such as "[the plan](Design%20brief.md)".
export const linkPath = (href) => { try { return decodeURIComponent(href); } catch { return href; } };

// A card named by its key, id, file or an alias: "[[WEB-12]]" in a document. Aliases hold older keys and
// titles, so "[[Card title]]" also names the card, as in Obsidian; callers check documents first. "[[WEB-12 A title]]" was
// the name of its file: a link in a comment or on a board keeps an earlier title, and its key still says which card it is.
export function resolveCard(reference, tasks) {
  const name = plain(reference.split("|")[0].split("#")[0].split("/").pop().replace(/\.md$/i, "").trim());
  if (!name) return null;
  const key = /^(\S+-\d+) /.exec(name)?.[1];
  return tasks.find(t => t.id.toLocaleLowerCase() === name || (t.key || "").toLocaleLowerCase() === name) ||
    tasks.find(t => plain(fileName(t)) === name) || tasks.find(t => [...(t.aliases || []), t.title || ""].some(a => plain(a) === name)) ||
    (key && tasks.find(t => [t.key || "", ...(t.aliases || [])].some(a => plain(a) === key))) || null;
}

export function documentHeadings(text) {
  const headings = [];
  let position = 0, fence = null;
  for (const line of text.split("\n")) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
    } else if (!fence) {
      const heading = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line);
      if (heading) headings.push({ level: heading[1].length, title: heading[2], from: position, to: position + line.length });
    }
    position += line.length + 1;
  }
  return headings;
}

export function documentOutline(text) {
  const roots = [], stack = [];
  for (const heading of documentHeadings(text)) {
    const entry = { ...heading, children: [] };
    while (stack.length && stack.at(-1).level >= entry.level) stack.pop();
    (stack.at(-1)?.children || roots).push(entry);
    stack.push(entry);
  }
  return roots;
}

export function documentSection(text, fragment) {
  if (!fragment) return text;
  const value = fragment.replace(/^#/, "");
  if (value.startsWith("^") || /^%5e/i.test(value)) {
    let id; try { id = decodeURIComponent(value).slice(1); } catch { return ''; }
    const lines = text.split('\n'); let fence = null;
    for (let n = 0; n < lines.length; n++) {
      const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[n]);
      if (marker) { if (!fence) fence = marker[1]; else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null; continue; }
      if (fence || !lines[n].trimEnd().endsWith('^' + id)) continue;
      const markerAt = lines[n].lastIndexOf('^' + id);
      if (markerAt && !/\s/.test(lines[n][markerAt - 1])) continue;
      if (!lines[n].slice(0, markerAt).trim()) {
        let end = n; while (end > 0 && !lines[end - 1].trim()) end--;
        if (!end) return '';
        let start = end - 1;
        while (start > 0 && lines[start - 1].trim() && !/^#{1,6}\s/.test(lines[start - 1])) start--;
        return lines.slice(start, end).join('\n').trim();
      }
      let start = n;
      while (start > 0 && lines[start - 1].trim() && !/^#{1,6}\s/.test(lines[start - 1])) start--;
      return [...lines.slice(start, n), lines[n].slice(0, markerAt)].join('\n').trim();
    }
    return '';
  }
  const headings = documentHeadings(text);
  const decode = part => { try { return decodeURIComponent(part).toLocaleLowerCase(); } catch { return part.toLocaleLowerCase(); } };
  const path = value.split('#').map(decode), stack = [];
  const at = headings.findIndex(h => {
    while (stack.length && stack.at(-1).level >= h.level) stack.pop();
    stack.push(h);
    return path.length <= stack.length && path.every((name, i) => stack[stack.length - path.length + i].title.toLocaleLowerCase() === name);
  });
  if (at < 0) return "";
  const end = headings.slice(at + 1).find(h => h.level <= headings[at].level)?.from ?? text.length;
  return text.slice(headings[at].from, end);
}

// The path of a file on the disk. `place`: the folder of the project, because a record does not know a new name of it.
export function vaultPath(record, place) {
  return record.file.replace(/^Projects\/[^/]+/, (own) => place || own).replace(/[^/]+(\.md)$/i, (_, end) => fileName(record) + end);
}
export function obsidianDocumentURI(record, { vault, folder = "", place }) {
  if (!vault?.trim()) return "";
  const prefix = folder.trim().replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (prefix.split("/").includes("..")) throw Error("Use a folder inside your Obsidian vault.");
  const file = [prefix, vaultPath(record, place)].filter(Boolean).join("/");
  if (!file || file.split("/").includes("..")) throw Error("This document has no valid vault path.");
  return `obsidian://open?${new URLSearchParams({ vault: vault.trim(), file })}`;
}

export function documentStats(text) {
  return documentCounts(text);
}
