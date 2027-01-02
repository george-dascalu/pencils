// The note that says which device is the home device, and which form the files of Pencils have.
export const HOME = "Home device.md";
// A version that writes another form gets the next number, and puts it into the note before its first save. A device with
// an older version then changes nothing, because it would damage the new form.
export const FORMAT = 3; // 2: a file has its title as its name (F0.24-94). 3: a card can have one time (F0.25-18)

// Without an ID: Sync merged the note from two, or a person changed it. An empty note is no note: Obsidian empties a file
// before it writes the text, and the app can stop between the two. Without a format: the note says nothing about the files.
export function homeOf(text) {
  if (!text?.trim()) return null;
  const line = (key, value) => new RegExp(`^${key}: *(${value})\\s*$`, "m").exec(text)?.[1];
  const formats = [...text.matchAll(/^format: *(\d+)\s*$/gm)].map(([, format]) => Number(format)); // Sync can join two notes
  let name = "another device";
  try { name = JSON.parse(line("name", '".*"')) || name; } catch { /* a person can change it */ }
  return { id: line("device", "[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}") || null, name, format: formats.length ? Math.max(...formats) : null };
}
export const homeNote = (id, name) => `---\ndevice: ${id}\nname: ${JSON.stringify(name)}\nformat: ${FORMAT}\n---\nThis device gives the cards of Pencils their numbers and corrects them. To use another one, open the settings of Pencils there. Do not delete this note.\n`;
