import { test } from "node:test";
import assert from "node:assert/strict";
import { lineReader } from "../server/card-line.js";
import { helpArticles } from "../public/help-content.js";
import { validateDates } from "../server/model.js";
import { tags as checkTags } from "../server/values.js";

// Owner request, 1 January 2027: one line with a project, a type, a date and a time makes the card.
const config = (types, more) => ({ statuses: ["todo", "done"], done: ["done"], types, ...more });
const projects = [
  { id: "p-home0001", key: "HOME", title: "Home", schema: config(["task", "user-story"]) },
  { id: "p-garden01", key: "GARD", title: "The garden", schema: config(["task", "bug", "epic"]) },
];
const now = new Date(2026, 11, 30, 14, 5); // a Wednesday
const read = (text, more) => lineReader(more?.projects || projects, "p-home0001")(text, now);
const card = (text, more) => { const { title, project, type, due = null, start_time: from, due_time: to, start, tags } = read(text, more); return [title, project.slice(2, 6), type, ...(from ? [`${start} ${from} ${due} ${to}`] : [due]), ...tags]; };

test("before a colon: the project, the type, or both", () => {
  assert.deepEqual(read("Fix the gate"), { project: "p-home0001", title: "Fix the gate", type: "task", tags: [] });
  for (const [line, project, type] of [["GARD: Fix it", "gard", "task"], ["gard bug: Fix it", "gard", "bug"], ["The Garden: Fix it", "gard", "task"], ["the garden / Bug: Fix it", "gard", "bug"], ["p-garden01, epic: Fix it", "gard", "epic"], ["User story: Fix it", "home", "user-story"]])
    assert.deepEqual(card(line), ["Fix it", project, type, null], line);
  // Another word before a colon is a part of the title.
  for (const line of ["Bug: Fix it", "Garden: Fix it", "GARD story: Fix it", "Read 2001: A Space Odyssey", "https://example.com/a", "GARD:", "Ask: GARD: why"]) assert.deepEqual(card(line), [line, "home", "task", null], line);
  const twins = [...projects, { ...projects[1], id: "p-second01", key: "SEC" }];
  assert.deepEqual(card("The garden: Fix it", { projects: twins }), ["The garden: Fix it", "home", "task", null], "two projects with this name");
  assert.deepEqual(card("SEC: Fix it", { projects: twins }), ["Fix it", "seco", "task", null]);
});

test("at the end: a date and a time", () => {
  for (const [line, day] of [["today", "2026-12-30"], ["Tomorrow", "2026-12-31"], ["on Friday", "2027-01-01"], ["by wednesday", "2027-01-06"], ["2027-02-03", "2027-02-03"], ["3 February", "2027-02-03"], ["30 Dec", "2026-12-30"], ["for 29th Dec", "2027-12-29"], ["29 dec 2026", "2026-12-29"], ["due: Friday", "2027-01-01"], ["due by 3 May", "2027-05-03"]])
    assert.deepEqual(card(`Call Ada ${line}`), ["Call Ada", "home", "task", day], line);
  const day = "2026-12-31", timed = (from, to, end = day) => ["Call Ada", "home", "task", `${day} ${from} ${end} ${to}`];
  for (const [line, ...times] of [["tomorrow 14:00", "14:00", "15:00"], ["14:00-15:30 tomorrow", "14:00", "15:30"], ["tomorrow from 9:00 to 9:45", "09:00", "09:45"], [", tomorrow, 2pm – 3:15 pm", "14:00", "15:15"], ["on 31 Dec at 12am", "00:00", "01:00"], ["tomorrow 1pm", "13:00", "14:00"], ["tomorrow 23:30", "23:30", "00:30", "2027-01-01"], ["tomorrow 22:00-01:00", "22:00", "01:00", "2027-01-01"]])
    assert.deepEqual(card(`Call Ada ${line}`), timed(...times), line);
  assert.deepEqual(card("Run 7:00-7:45"), ["Run", "home", "task", "2026-12-30 07:00 2026-12-30 07:45"], "a time alone is today");
  assert.deepEqual(card("GARD bug: Fix the gate #tools tomorrow 14:00-15:30 #shop/wood"), ["Fix the gate", "gard", "bug", "2026-12-31 14:00 2026-12-31 15:30", "tools", "shop/wood"]);
});

test("a word that can mean something else stays in the title", () => {
  for (const line of ["Tomorrow never dies", "Today", "tomorrow 14:00", "Watch The Day After Tomorrow", "Water the bed every Monday", "See Ada next Friday", "Away Monday to Friday", "Closed on Saturday and Sunday", "Buy 4 marbles", "Look at the sun", "Pay 31 February", "Plan 2027-02-30",
    "Platform 9 at 25:00", "Lunch 2:00-3:00pm", "Lunch 14:00pm", "Lunch 0:30am", "Lunch 14:00-14:00", "Call Ada every other Friday", "Call Ada on the first Monday", "Call Ada a week from Monday", "Closed Monday, Tuesday", "Closed 3 May, 4 May", "Not on Friday",
    "Water the bed every Monday 9:00", "See Ada next Friday at 14:00", "Pay 31 February 14:00", "Breaks 10:30, 15:30", "Read John 3:16", "Call Ada tomorrow 3:00", "Ada was born on 3 May 1990", "Call Ada 9999-12-31 23:30", "Lunch 12-1pm", "Watch Tomorrow.", "Room 101", "Fix issue #12"]) assert.deepEqual(card(line), [line, "home", "task", null], line);
  assert.deepEqual(read("#idea"), { project: "p-home0001", title: "#idea", type: "task", tags: ["idea"] });
  assert.deepEqual(card("GARD bug: Tomorrow"), ["Tomorrow", "gard", "bug", null]);
  assert.deepEqual(card("Swim tomorrow 06:30"), ["Swim", "home", "task", "2026-12-31 06:30 2026-12-31 07:30"]);
});

test("the store accepts each line, and no tag goes away", () => {
  const words = Array.from({ length: 40 }, (_, i) => `#tag${i}`), many = read(`Post ${words.join(" ")} tomorrow 23:30`);
  assert.equal(many.tags.length + many.title.split("#").length - 1, 40);
  assert.ok(checkTags([...many.tags, "inbox"]));
  for (const line of ["Call Ada 2999-12-31 23:30", "Call Ada tomorrow 23:59", "Call Ada 29 Feb", "Call Ada 0:00"]) validateDates(read(line));
});

test("a pasted page takes no time to read", () => {
  const started = performance.now();
  for (const page of [`${"a ".repeat(25_000)}: b`, `a${",".repeat(50_000)} tomorrow`, `${"9:00 ".repeat(10_000)}x`]) assert.equal(read(page).due, undefined);
  const line = `${"a ".repeat(90)}: b`, all = lineReader(Array.from({ length: 300 }, (_, i) => ({ ...projects[0], id: `p-${i}`, key: `K${i}`, title: `Project ${i}` })), "p-1");
  for (let i = 0; i < 300; i++) assert.equal(all(line, now).title, line);
  assert.ok(performance.now() - started < 1000);
});

test("a project that turned a field off, or that has rules for its types, takes the line too", () => {
  const off = (...fields) => ({ projects: [{ ...projects[0], schema: config(["task", "bug"], { off: fields }) }] });
  assert.deepEqual(card("Call Ada tomorrow 14:00", off("due")), ["Call Ada tomorrow 14:00", "home", "task", null]);
  assert.deepEqual(card("Call Ada 14:00 tomorrow", off("start")), ["Call Ada 14:00", "home", "task", "2026-12-31"]);
  assert.deepEqual(card("Bug: Call Ada #phone", off("type", "tags")), ["Bug: Call Ada #phone", "home", "task", null]);
  const strict = [{ ...projects[0], schema: config(["task", "epic"], { hierarchy: { mode: "enforced", roots: ["epic"], children: { epic: ["task"], task: [] } } }) }];
  assert.deepEqual(card("Grow beans", { projects: strict }), ["Grow beans", "home", "epic", null], "a type that needs no parent");
  assert.deepEqual(card("Task: Grow beans", { projects: strict }), ["Task: Grow beans", "home", "epic", null]);
  const broken = { ...projects[1], schema: { types: [] } };
  assert.deepEqual(card("GARD: Fix it", { projects: [projects[0], broken] }), ["GARD: Fix it", "home", "task", null], "a project whose note has an error");
  assert.deepEqual(lineReader([], null)("Call Ada tomorrow #phone", now), { project: null, title: "Call Ada tomorrow", tags: ["phone"] }, "without a project, only the tags");
});

// Owner request, 2 January 2027 (F0.25-32): "Build it: tracker". A line with the name of a tracker and a value is an entry.
const life = [...projects, { id: "p-life0001", key: "LIFE", title: "Life", schema: config(["task", "tracker", "walk"]) }];
const tracker = (title, log, more) => ({ id: `t-${title}`, project: "p-life0001", type: "tracker", title, log, show: "days", ...more });
const weight = tracker("Weight 2026", ["Weight: kg"], { show: "line", goal: 70, per: "week", tags: ["health"] }), food = tracker("Cat food", ["Food: g"]), workout = tracker("Workout 2026", ["Kind: Run | Swim", "Time: min", "Distance: km", "Place: text"]);
const stretch = tracker("Stretch", []), plants = tracker("Plants", ["Plant: text", "Dose: ml"]), meals = tracker("Meals", ["Dinner: text"], { show: "week" }), journal = tracker("Journal", ["Entry: text"]), trackers = [weight, food, workout, stretch, plants, meals, journal];
const line = (text, { cards = trackers, at = now, among = life } = {}) => lineReader(among, "p-home0001", cards)(text, at);
const logged = (text, more) => { const { entry } = line(text, more); return entry ? [entry.to.title, entry.add, ...(entry.starts ? [entry.starts.title] : [])] : null; };

test("a line with the name of a tracker and its value is an entry of it", () => {
  for (const [text, title, add] of [
    ["Weight: 71.4 kg", "Weight 2026", "2026-12-30 14:05 71.4 kg"], ["weight: 71,4", "Weight 2026", "2026-12-30 14:05 71.4 kg"], ["Weight 2026: 71.4kg", "Weight 2026", "2026-12-30 14:05 71.4 kg"],
    ["Life weight: 71.4 kg", "Weight 2026", "2026-12-30 14:05 71.4 kg"], ["LIFE / cat-food: 40 g, all of it", "Cat food", "2026-12-30 14:05 40 g, all of it"],
    ["Workout: Run, 35 min, 5.2 km", "Workout 2026", "2026-12-30 14:05 Kind: Run, Time: 35 min, Distance: 5.2 km"], ["Workout: Time: 35 yesterday", "Workout 2026", "2026-12-29 Time: 35 min"], ["Workout: run, 35 min 08:10", "Workout 2026", "2026-12-30 08:10 Kind: Run, Time: 35 min"], ["Workout: time: 35 min, swim, in the lake", "Workout 2026", "2026-12-30 14:05 Kind: Swim, Time: 35 min, in the lake"],
    ["Stretch: done", "Stretch", "2026-12-30 14:05 done"], ["Stretch: Done, on the mat", "Stretch", "2026-12-30 14:05 done, on the mat"],
    ["Plants: Ficus, 5 ml", "Plants", "2026-12-30 14:05 Plant: Ficus, Dose: 5 ml"], ["Workout: Run, 35 min, pace 5:30 in the end", "Workout 2026", "2026-12-30 14:05 Kind: Run, Time: 35 min, pace 5:30 in the end"], ["Journal: Entry: a good day, in May", "Journal", "2026-12-30 14:05 a good day, in May"], ["Plants: Plant: Ficus", "Plants", "2026-12-30 14:05 Plant: Ficus"],
  ]) assert.deepEqual(logged(text), [title, `- ${add}`], text);
  // The day and the time at the end, as for a card. A day before today has no time of its own.
  for (const [end, at] of [["today", "2026-12-30 14:05"], ["08:10", "2026-12-30 08:10"], ["at 2pm", "2026-12-30 14:00"], ["yesterday", "2026-12-29"], [", yesterday 21:30", "2026-12-29 21:30"], ["21:30 on 2026-12-28", "2026-12-28 21:30"], ["24 Dec 2026", "2026-12-24"], ["0:00", "2026-12-30 00:00"]])
    assert.deepEqual(logged(`Cat food: 40 g ${end}`), ["Cat food", `- ${at} 40 g`], end);
});

test("each example of the help page is correct", () => {
  const { html } = helpArticles.flatMap(({ sections }) => sections).find(({ id }) => id === "line-entry"), examples = [...html.matchAll(/<code>([^<]+: [^<]+)<\/code>/g)].map(([, text]) => text);
  const among = [...life, { id: "p-help0001", key: "HQ", title: "Home", schema: config(["task", "tracker"]) }], cards = [weight, workout, stretch, { ...food, project: "p-help0001" }];
  assert.ok(examples.length >= 10);
  for (const text of examples) assert.equal(!logged(text, { cards, among: among.filter(({ id }) => id !== "p-home0001") }), /tomorrow$|same as/.test(text), text);
});

test("a line that is not certain stays a card, with all its words", () => {
  const old = lineReader(life, "p-home0001");
  for (const text of ["Weight", "Weight: buy a scale", "Weight: 71.4 lb", "Weight: 1,234", "Weight: 71.4 kg #health", "Height: 180 cm", "Workout: new shoes", "Workout: Run, 35", "Workout: 35 min, 10 min", "Stretch: buy a mat", "Plants: buy soil", "Meals: Dinner: Soup", "Meals: Soup",
    // Two words for one field, and words that say a different day than the entry would have.
    "Workout: Run, Swim", "Workout: Run, 35 min, swim", "Cat food: 40 g, 2 days ago", "Cat food: 40 g, from last night", "Workout: Run, the one of Monday morning", "Cat food: 40 g, last weekend", "Cat food: 40 g, last Fri", "Cat food: 40 g, the day before", "Stretch: done, 2 days back", "Cat food: 40 g, on 12 Jan at the vet", "Cat food: 40 g, from 2026-12-10 evening", "Cat food: 40 g, at 7:00 before the walk",
    // A day or a time after a note or a text can be a part of these words.
    "Cat food: 40 g, same as yesterday", "Cat food: 40 g, ask Ada at 10:00", "Stretch: done, before the train of 9:00", "Workout: Run, Place: the party yesterday", "Plants: Plant: Ficus today", "Journal: Entry: the plan, done yesterday",
    // A day or a time that is not over is a plan, and a day that is not sure is no day.
    "Workout: Run tomorrow", "Workout: Run 18:00", "Workout: Run Friday 9:00", "Cat food: 40 g 31 Dec", "Workout: Run 9:00-9:45", "Workout: Run, next Monday", "Workout: Run every Monday", "Cat food: 40 g 6:30", "Cat food: today", "Cat food: 14:00",
    // The project and the type come first.
    "Life walk: 5", "GARD: 5 g", `Cat food: 40 g, ${"a ".repeat(600)}`]) {
    assert.equal(logged(text), null, text);
    assert.deepEqual(line(text), old(text, now), text);
  }
  const garden = { ...weight, id: "t-other", project: "p-garden01" };
  assert.equal(logged("Weight: 71.4 kg", { cards: [...trackers, garden] }), null, "two projects have a tracker with this name");
  assert.deepEqual(line("GARD weight: 71.4 kg", { cards: [...trackers, garden] }).entry.to, garden);
  assert.equal(logged("Weight: 71.4 kg", { cards: [weight, { ...weight, id: "t-twin" }] }), null, "two trackers of one project");
  assert.equal(logged("Weight: 71.4 kg", { cards: [weight, { ...weight, id: "t-all", title: "Weight" }] }), null, "one of them without a year");
  for (const cards of [[{ ...weight, archived: true }], [{ ...weight, log: ["Weight: kg", "weight: kg"] }], [{ ...weight, log: null }], [{ ...weight, project: "p-closed01" }]]) assert.equal(logged("Weight: 71.4 kg", { cards }), null);
  assert.equal(logged("Weight: 71.4 kg", { cards: [weight, { ...weight, id: "t-old", title: "Weight 2025" }] })?.[0], "Weight 2026");
  // A word that is a project or a type of the chosen project has its meaning from before.
  assert.equal(line("Home: 71.4 kg", { cards: [{ ...weight, title: "Home" }] }).entry, undefined);
});

test("the first line of a new year starts the tracker of that year", () => {
  const at = new Date(2027, 0, 1, 7, 12), { entry } = line("Weight: 71.4 kg", { at });
  assert.deepEqual([entry.to, entry.add, entry.starts], [weight, "- 2027-01-01 07:12 71.4 kg", { title: "Weight 2027", type: "tracker", log: weight.log, show: "line", goal: 70, per: "week", tags: ["health"], creation_request: "after-t-Weight 2026-2027" }]);
  assert.deepEqual(logged("Weight: 71.4 kg yesterday", { at }), ["Weight 2026", "- 2026-12-31 71.4 kg"]);
  const next = { ...weight, id: "t-next", title: "Weight 2027" };
  assert.deepEqual(logged("Weight: 71.4 kg", { at, cards: [weight, next] }), ["Weight 2027", "- 2027-01-01 07:12 71.4 kg"]);
  assert.equal(logged("Weight: 71.4 kg", { at, cards: [weight, { ...next, archived: true }] }), null, "the tracker of this year is in the archive");
});
