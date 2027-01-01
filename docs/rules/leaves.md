# Leaves and Wells: rules

Part of the project rules. `AGENTS.md` has the rules that hold in every area; read it first.

- A **Leaf** is a saved view over the cards of several **Wells** ("data well" where it needs an explanation). "View" stays the word for List, Kanban and so on. The design is `docs/superpowers/specs/2027-01-01-wells-and-leaves-design.md`.
- A Leaf is a project record with `leaf: { wells, new_cards }`. It has no key and holds no cards, boards or documents. It stores only the views that are off (`leafViews`); all else comes from its Wells at each load.
- `server/leaves.js` has all the server rules. The HTTP server (`application.ts`) and the plugin (`plugin/src/dispatch.js`) both send each request for a Leaf through `leafRequest`, so a new route needs no code for a Leaf: it refuses what it does not know.
- A card has one address, in its own project. Use `route("tasks", id)`, never the project of the page. A Leaf refuses a card ID.
- Code that asks for the rules of one card uses `configOf(state.config, card)`; code that reads the project of one card uses `home(state, card)`; an editor of one card gets `cardContext(ctx, card)` (`public/leaves.js`). For a card of a normal project these give the page's own, so there is no second path. `state.config` of a Leaf is the union: use it for columns, filters and groups only.
- A new card goes to `newCardProject(state, defaults)`. An empty answer means that no Well takes one: hide or refuse the action.
- A Leaf has no manual order, and a card never changes its project by a drag, a group, a paste or a relation.
- A list of projects to choose from leaves Leaves out (`!project.leaf`), and a count of cards across projects skips them, or it counts each card twice.
- A Well that is not a project (`server/wells.js`) has a record in the note of its organisation, a secret, and a copy of its data. Never write the secret or the copy into the vault, an answer, a log or an error message. A new kind of Well uses the same three parts.
- The server and the plugin differ only in their host (`server/well-host.js`, `plugin/src/well-host.js`). The server refuses private addresses; keep the check after each redirect.
- A secret belongs to the address that the person gave with it. After a change of the address, ask for the secret again, and send no secret after a redirect. Obsidian follows a redirect and sends the headers on, so first ask the address who it is, without the secret (`readJira`).
- A secret also belongs to its person (`by`). Another person who changes what it reads must give their own.
- A source must not hold the page back or stop the others: wait at most `patience`, answer with the copy that is here, and say so (`reading`, `error`). One Well that fails shows its own message. The `version` of an answer is that of before its first read, or the page misses a change that comes while it waits.
- A Well that gives cards has `fields` in its kind (`KINDS` in `server/wells.js`). A source on this computer is `near`: it has no secret and no copy, and its page waits for a new read. Obsidian calls `wells.changed()` after a change of a note.
- The server shows notes of its `OBSIDIAN_ROOT` to each person of the organisation, so only an administrator chooses them. Give names and properties, and never the text of a note or a tag in it.
- A restored version of an organisation keeps the Wells of now (`restoreVersion`), because an older one can read what a person must no longer see.
- The notes of Pencils itself are never in a list: each person sees only the projects that they can open. Compare folders by their number on the disk, because a mount gives the same folder a second path.
- An issue of Jira or a note of Obsidian is a card in `state.tasks` that is in no project: `readOnlyCard(card)` (`public/source-model.js`). Its `project` is the ID of its Well. A new action on a card, a selection or a drop must leave it out or refuse it with `READ_ONLY`. The card editor never opens it: `public/source-card.js` shows its details, and in Obsidian a note opens as itself. Show its ID with `cardKey`, because a note has none. Show its status with `statusName`, because its column is only the group of that status.
- A file, a calendar and an answer of another program can hold anything. Read a saved Leaf with `stored` (`server/leaves.js`) and not with `leaf`, and give each repeat and each list from outside a limit.
- An event of a calendar is not a card: it has `well`, no `project` and no status. Draw it with `calendarEvents` (`public/calendar-events.js`), and never put it into `state.tasks`. It has no `data-calendar-card`, so drag, resize and the card menu leave it alone.
- A card can name a parent or a blocker that is not on the page, because a Well shows only its open cards. Treat this as "the server knows", and not as an error.
- A person sees the cards of the Wells that they can open. The others are only counted (`unavailable`), without a name.
