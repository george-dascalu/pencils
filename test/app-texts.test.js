// The owner's rule of 2 January 2027: each text in the app is in ASD-STE100 (docs/rules/words.md). This finds the
// faults that a program can find. Passive sentences and wrong articles need a reader.
import test from "node:test";
import assert from "node:assert/strict";
import { files, textsIn, textsOf } from "../scripts/app-texts.mjs";

// History, and the same words as in the changelog.
const LEFT = ["public/roadmap.js"];
// Data, not texts: a file of the vault, a value that the code compares, and the name of a header.
const DATA = ["Task number registry. Keep this file with the project when moving or backing up the vault.", "Reconnect required", "Pending", "Sending", "Content-Encoding", "Accept-Encoding", "X-Accel-Buffering"];
// Names, not verbs.
const NAMES = /^(\w*thing|bring|during|headings?|drawings?|strings?|spring|siblings?|morning|evening|meetings?|warnings?|settings?|planning|mapping|spelling|ascending|descending)$/i;
// Names of a filter and of a view. "Has text" can also mean "is not empty".
const LABELS = /^(?:(?:\S+ )?(?:contains|does not contain)|reading|spacing)$/i;
const WORDS = {
  "a short form: write the full words": /\b\w+n[’']t\b|\b(?:it|that|there|you|we|they|what|who|here|let|I)[’'](?:s|re|ll|ve|d|m)\b/gi,
  "should, may, might, could, would: must, can or the present": /\b(?:should|might|could|would|shall)\b|\bmay\b/g,
  "see the word list in docs/rules/words.md": /\b(?:invalid|illegal|unable|unavailable|please|simply|currently|ensure|verify|detect(?:s|ed)?|locate|obtain(?:s|ed)?|retrieve|enabled?|enables|disabled?|disables|toggles?|allow(?:s|ed)?|permits?|requires?|required|exceed(?:s|ed)?|contain(?:s|ed)?|retain(?:s|ed)?|preserve[sd]?|remains?|attempt(?:s|ed)?|modify|modified|alter|purchase[sd]?|utili[sz]e[sd]?|perform(?:s|ed)?|via|missing|just|failed to|needs? to|e\.g\.|i\.e\.|etc|prior to|subsequently|upon|occur(?:s|red)?|encounter(?:s|ed)?|successfully)\b/gi,
};
export function faults(text) {
  const found = [];
  text = text.replace(/\b[A-Z_]+=\S+/g, "{}"); // AUTH_MODE=required is a setting of the server
  if (/^AUTH_MODE must be /.test(text)) return found; // it names the values of that setting
  if (/Live preview/.test(text)) text = text.replace(/\bReading\b/g, "{}"); // the three views of a document
  if (LABELS.test(text)) return found;
  for (const [why, pattern] of Object.entries(WORDS)) for (const word of text.match(pattern) || []) found.push(`${word} (${why})`);
  const wait = /^\S*ing\b[^.!?]*…$/i.test(text); // "Saving…"
  for (const word of text.match(/[A-Za-z]{2,}ing\b(?! view)/g) || []) if (!NAMES.test(word) && !(wait && text.startsWith(word))) found.push(`${word} (an "-ing" form)`);
  for (const sentence of text.split(/(?<=[.!?:;…])\s+/)) if (sentence.split(/\s+/).length > 25) found.push(`${sentence.split(/\s+/).length} words in a sentence (at most 25)`);
  return found;
}

test("the list finds texts in strings, templates and the labels of HTML, and no code", () => {
  const texts = (source) => textsIn(source).map(({ text }) => text);
  assert.deepEqual(texts('import x from "Not this one"; toast("The card is saved."); const a = ".card .title", b = "card-open is-on";'), ["The card is saved."]);
  assert.deepEqual(texts('const html = `<p class="Some Class">You have <b>${count}</b> cards.</p><button title="Close card">${icon}</button>`;'), ["Close card", "You have {} cards."]);
  assert.deepEqual(texts('const off = linked ? `disabled title="The source has this field."` : "(a value with no name)";'), ["The source has this field.", "(a value with no name)"]);
  assert.deepEqual(texts("throw new Problem(400, 'It\\u2019s late.');"), ["It’s late."]);
});

test("the check finds each kind of fault, and names and waits are correct", () => {
  for (const text of ["You can't save.", "The card could not be saved.", "Please try again.", "Invalid date.", "Save before closing.", "Word ".repeat(26).trim()]) assert.equal(faults(text).length > 0, true, text);
  for (const text of ["Saving…", "Loading your boards…", "The meeting has a warning.", "Pencils cannot save the card. Try again.", "{} cards are done."]) assert.deepEqual(faults(text), [], text);
});

for (const file of files().filter((name) => !LEFT.includes(name))) test(`${file}: the texts for people are in Simplified Technical English`, () => {
  const wrong = textsOf(file).filter(({ text }) => !DATA.includes(text)).flatMap(({ line, text }) => faults(text).map((fault) => `${file}:${line} "${text.slice(0, 90)}" has ${fault}`));
  assert.deepEqual(wrong, [], "see docs/rules/words.md");
});
