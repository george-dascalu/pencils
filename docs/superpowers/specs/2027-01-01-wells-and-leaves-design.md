# Wells and Leaves: design

Owner request of 1 January 2027: data sources and views as in Grafana, with several sources in one view.

## Words

- **Well** (data well): a source of cards. A Pencils project is a Well. Later, a calendar link, a Jira query and a folder of notes are Wells too.
- **Leaf** (plural: Leaves): a saved view that shows the cards of one or more Wells. "View" stays the word for List, Kanban, Calendar and so on.

## What a Leaf is

A Leaf is a project record (`Projects/<id>/project.md`) with one more property. It holds no cards, no boards and no documents.

```yaml
kind: project
leaf:
  wells:
    - project: p-1a2b3c4d
      show: open        # open or all
    - project: p-5e6f7a8b
      show: all
  new_cards: p-1a2b3c4d # the Well that gets a new card
```

So a Leaf has an address, an organisation, a name, a colour, bookmarks, an audit log and a backup with no new code. The sidebar, Home and the plugin's panel list it with the projects.

## How it works

`server/leaves.js` holds all the rules. The HTTP server and the plugin's `dispatch.js` both call it, so a Leaf works the same in the app and in Obsidian.

| Request | What a Leaf does |
|---|---|
| `GET /projects/<leaf>` | Joins the cards of its Wells that this person can open |
| `GET /projects/<leaf>/delta` | The cards that changed in its Wells; "load all" if a card left the Leaf or a project changed |
| Any request for one card | Refused. A card has one address, in its own project, and the page uses that one |
| `POST /projects/<leaf>/tasks` | Makes the card in the project that the form names, else in `new_cards` |
| Files of a card | Refused. The page asks the card's own project |
| Boards, documents, automations, connections, imports | Refused: these belong to a project |
| `/events?project=<leaf>` | Sends the changes of its Wells |

### Statuses, types and fields

- The Leaf shows each status of its projects, in the order of the first project, and then the others. Projects with the same statuses share the columns.
- A status counts as done only if each project that has it says so. An open card is never shown as done.
- A change of a card follows the rules of its own project. The page offers only the statuses, the types and the people that the card's project has.
- A Leaf stores only the views that it turns off. It takes all the rest from its Wells at each load, so it is never out of date.
- Own fields join by their ID. If two projects use one ID for different types, the columns and filters of the Leaf leave the field out. The card still shows it.

### Access

- A person sees only the cards of the Wells that they can open. The page says how many Wells it leaves out, without their names.
- A change needs write access to the card's own project. Access to the Leaf is not enough.
- A person can choose only Wells that they can open. A Leaf or a personal space cannot be a Well.
- A Well that a person cannot open stays in the Leaf when they save its settings, unless they ask to take it out.

### What a Leaf does not do

- It has no manual order, because the order of a card belongs to its project.
- It copies no card. If a Leaf is deleted, no card is lost.

## Order of the work

1. Leaves over several projects, in the app and in the plugin.
2. Calendar Wells: a secret iCal link, read-only.
3. Jira Wells, read-only.
4. Wells from other notes in the vault.
5. Changes that go back to the source.

Steps 2 and 3 add Wells that are not projects. Each one gets a record of its own, and its secret stays out of the vault in the plugin (`app.secretStorage`).
