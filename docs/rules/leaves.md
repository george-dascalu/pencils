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
- A person sees the cards of the Wells that they can open. The others are only counted (`unavailable`), without a name.
