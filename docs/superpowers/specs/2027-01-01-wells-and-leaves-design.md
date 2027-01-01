# Wells and Leaves: design

Owner request of 1 January 2027: data sources and views as in Grafana, with several sources in one view.

## Words

- **Well** (data well): a source of cards. A Pencils project is a Well. A calendar link, a Jira query and a list of notes are Wells too.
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

## Wells that are not projects

Steps 2 and 3 add Wells from other programs. All of them have the same three parts.

- **The record** has the name, the kind and the colour. A Jira query also has its address and its query there. It is in the note of the organisation: `wells: [{ id: "w-…", kind, title, color }]`. So a person sets a Well up one time, and each Leaf of the organisation can use it. A Leaf has the IDs in `leaf.outside`.
- **The secret** is the link of a calendar, or the e-mail and the API token of Jira. The server keeps it encrypted in `.pencils/well-links.json`. The plugin keeps it in Obsidian's store for secrets (`app.secretStorage`) on the device. No note and no answer of the server has it, so a second device needs it too.
- **The copy** is the data of the last read. The server has it in its memory. The plugin has it in IndexedDB on the device, and not in the vault, because Sync must not carry data of another program. A copy is fresh for 15 minutes. After an error the old copy stays, with the error beside it.

`server/wells.js` has the rules. `server/well-host.js` and `plugin/src/well-host.js` give it a request to the network and the two stores.

### Calendars

- An event is not a card. It has no status, and nobody can change it in Pencils. It shows only in the Calendar (Month, Week, Agenda, and one row in the Planner).
- The page asks for the events of the days that it shows: `GET /api/projects/<leaf>/events?from&to&zone`. The answer has each event on the clock of the person.
- Search finds an event by its name or its place. The filters are about the fields of cards, so they hide no event.
- `server/calendar-read.js` reads the iCalendar text. A repeat that it does not know shows its first date, and the page says how many of them there are.
- The server takes only https links to public addresses, also after a redirect. The plugin also takes the addresses of the person's own network, because the request comes from their device.
- A link is read before it is saved, so a wrong link is never saved.
- One answer can look at 2,000,000 days, and a date that needs a time zone costs as much as 50 of them. A file that asks for more gets an error, so it cannot stop the server.
- A time that the clocks skip moves on with them, as RFC 5545 says: 02:30 is then 03:30.

### Jira

- A Well is one query (JQL) with the account of one person. Pencils reads `/rest/api/3/myself` first, because Jira answers a wrong token with an empty list and not with an error. Then it reads up to 1,000 issues from `/rest/api/3/search/jql`.
- An issue is a card that is in no note. Its ID is `<well>-<ID in Jira>`, and its project is the Well. The snapshot of the Leaf has these cards with the others, so each view, filter and group works for them.
- Jira can have many statuses. Each one has a category, and the category gives the column: To do, In progress or Done. The card shows the name that Jira uses.
- Jira gives no start date in its own fields, so an issue has only a due date.
- Nobody can change an issue in Pencils. The page turns its fields off, and the server has no address for the card.
- A token goes only to the address that the person gave with it. If the address in the note changes, the Well asks for a token again. No token goes on after a redirect. Obsidian follows a redirect by itself and sends the token on, so Pencils first reads `/rest/api/3/serverInfo` without a token. The site must name itself there.
- A query reads what the account of the token can see. So only the person who gave the token can change the query with it. Another editor must give their own token.
- A read has up to 40 pages, and each text of an issue has a limit, because a faulty Jira can answer without an end.
- The API tokens "with scopes" of Atlassian use another address. Pencils does not read them yet, and the form says so.
- After a read with other issues, the store makes a new version (`announce`), and the open pages load the Leaf again.

### Notes of Obsidian

- A Well is a folder, a tag, or both. A folder and a tag also hold what is below them. Its record is in the note of the organisation, so each device has it. It has no secret.
- A note is a card with the properties that people use most (`NAMES` in `server/notes-read.js`). The status of a note is free text, so words such as "reading" or "finished" put it into one of the three groups. The card shows the word of the note.
- The ID of a card comes from the path of its note. A note with a new name is a new card.
- In Obsidian, the properties and the tags come from the memory of Obsidian (`metadataCache`), so Pencils opens no note. A press opens the note, and not the details.
- The server reads the files below `OBSIDIAN_ROOT`, up to 10,000 in one place, and follows no link to another folder. Only an administrator adds or changes the list there.
- The folder of Pencils is not in a list, because its cards are in a project.
- A tag in the text of a note puts the note into a list, but the card shows only the tags of the properties. So a card has no word of the text.
- The tasks inside a note ("- [ ]") are not cards.
- The older connection "Obsidian folder" copies notes into one project and needs an ID in each note. It stays as it is.

### Later

- Step 5: changes that go back to the source, and a plan for an issue that stays in Pencils.
- A panel on Home that shows a Leaf.
