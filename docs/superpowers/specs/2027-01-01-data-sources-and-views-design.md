# Data sources and views: design

Owner request of 1 January 2027: data sources and views as in Grafana, with several sources in one view.

## Words

- **Data source**: a source of cards. A Pencils project is a data source. A calendar link, a Jira query and a list of notes are data sources too.
- **View**: it shows the cards of one or more data sources, and a person saves it under a name. In the code and below, it is a "saved view" (`saved_view`).
- **Layout**: List, Tree, Table, Kanban, Calendar and so on. Each view has them, and so does each project. Their older name in the code is "view" (`state.view`, `views_off`), and it stays there.

The first names were "Well" and "Leaf". The owner changed them on the same day, before a release, so no file has them.

## What a saved view is

A saved view is a project record (`Projects/<id>/project.md`) with one more property. It holds no cards, no boards and no documents.

```yaml
kind: project
saved_view:
  data_sources:
    - project: p-1a2b3c4d
      show: open        # open or all
    - project: p-5e6f7a8b
      show: all
  new_cards: p-1a2b3c4d # the data source that gets a new card
```

So a saved view has an address, an organisation, a name, a colour, bookmarks, an audit log and a backup with no new code. The sidebar, Home and the plugin's panel list it with the projects.

## How it works

`server/saved-views.js` holds all the rules. The HTTP server and the plugin's `dispatch.js` both call it, so a saved view works the same in the app and in Obsidian.

| Request | What a saved view does |
|---|---|
| `GET /projects/<view>` | Joins the cards of its data sources that this person can open |
| `GET /projects/<view>/delta` | The cards that changed in its data sources; "load all" if a card left the saved view or a project changed |
| Any request for one card | Refused. A card has one address, in its own project, and the page uses that one |
| `POST /projects/<view>/tasks` | Makes the card in the project that the form names, else in `new_cards` |
| Files of a card | Refused. The page asks the card's own project |
| Boards, documents, automations, connections, imports | Refused: these belong to a project |
| `/events?project=<view>` | Sends the changes of its data sources |

### Statuses, types and fields

- The saved view shows each status of its projects, in the order of the first project, and then the others. Projects with the same statuses share the columns.
- A status counts as done only if each project that has it says so. An open card is never shown as done.
- A change of a card follows the rules of its own project. The page offers only the statuses, the types and the people that the card's project has.
- A saved view stores only the layouts that it turns off. It takes all the rest from its data sources at each load, so it is never out of date.
- Own fields join by their ID. If two projects use one ID for different types, the columns and filters of the saved view leave the field out. The card still shows it.

### Access

- A person sees only the cards of the data sources that they can open. The page says how many data sources it leaves out, without their names.
- A change needs write access to the card's own project. Access to the saved view is not enough.
- A person can choose only data sources that they can open. A saved view or a personal space cannot be a data source.
- A data source that a person cannot open stays in the saved view when they save its settings, unless they ask to take it out.

### What a saved view does not do

- It has no manual order, because the order of a card belongs to its project.
- It copies no card. If a saved view is deleted, no card is lost.

## Order of the work

1. Saved views over several projects, in the app and in the plugin.
2. Calendar data sources: a secret iCal link, read-only.
3. Jira data sources, read-only.
4. Data sources from other notes in the vault.
5. Changes that go back to the source.

## Data sources that are not projects

Steps 2 and 3 add data sources from other programs. All of them have the same three parts.

- **The record** has the name, the kind and the colour. A Jira query also has its address and its query there. It is in the note of the organisation: `data_sources: [{ id: "ds-…", kind, title, color }]`. So a person sets a data source up one time, and each saved view of the organisation can use it. A saved view has the IDs in `saved_view.outside`.
- **The secret** is the link of a calendar, or the e-mail and the API token of Jira. The server keeps it encrypted in `.pencils/data-source-links.json`. The plugin keeps it in Obsidian's store for secrets (`app.secretStorage`) on the device. No note and no answer of the server has it, so a second device needs it too.
- **The copy** is the data of the last read. The server has it in its memory. The plugin has it in IndexedDB on the device, and not in the vault, because Sync must not carry data of another program. A copy is fresh for 15 minutes. After an error the old copy stays, with the error beside it.

`server/data-sources.js` has the rules. `server/data-source-host.js` and `plugin/src/data-source-host.js` give it a request to the network and the two stores.

### Calendars

- An event is not a card. It has no status, and nobody can change it in Pencils. It shows only in the Calendar (Month, Week, Agenda, and one row in the Planner).
- The page asks for the events of the days that it shows: `GET /api/projects/<view>/events?from&to&zone`. The answer has each event on the clock of the person.
- Search finds an event by its name or its place. The filters are about the fields of cards, so they hide no event.
- `server/calendar-read.js` reads the iCalendar text. A repeat that it does not know shows its first date, and the page says how many of them there are.
- The server takes only https links to public addresses, also after a redirect. The plugin also takes the addresses of the person's own network, because the request comes from their device.
- A link is read before it is saved, so a wrong link is never saved.
- One answer can look at 2,000,000 days, and a date that needs a time zone costs as much as 50 of them. A file that asks for more gets an error, so it cannot stop the server.
- A time that the clocks skip moves on with them, as RFC 5545 says: 02:30 is then 03:30.

### Jira

- A data source is one query (JQL) with the account of one person. Pencils reads `/rest/api/3/myself` first, because Jira answers a wrong token with an empty list and not with an error. Then it reads up to 1,000 issues from `/rest/api/3/search/jql`.
- An issue is a card that is in no note. Its ID is `<data source>-<ID in Jira>`, and its project is the data source. The snapshot of the saved view has these cards with the others, so each layout, filter and group works for them.
- Jira can have many statuses. Each one has a category, and the category gives the column: To do, In progress or Done. The card shows the name that Jira uses.
- Jira gives no start date in its own fields, so an issue has only a due date.
- Without "Allow changes", nobody can change an issue in Jira from Pencils. See "Changes that go back".
- A token goes only to the address that the person gave with it. If the address in the note changes, the data source asks for a token again. No token goes on after a redirect. Obsidian follows a redirect by itself and sends the token on, so Pencils first reads `/rest/api/3/serverInfo` without a token. The site must name itself there.
- A query reads what the account of the token can see. So only the person who gave the token can change the query with it. Another editor must give their own token.
- A read has up to 40 pages, and each text of an issue has a limit, because a faulty Jira can answer without an end.
- The API tokens "with scopes" of Atlassian use another address. Pencils does not read them yet, and the form says so.
- After a read with other issues, the store makes a new version (`announce`), and the open pages load the saved view again.

### Notes of Obsidian

- A data source is a folder, a tag, or both. A folder and a tag also hold what is below them. Its record is in the note of the organisation, so each device has it. It has no secret.
- A note is a card with the properties that people use most (`NAMES` in `server/notes-read.js`). The status of a note is free text, so words such as "reading" or "finished" put it into one of the three groups. The card shows the word of the note.
- The ID of a card comes from the path of its note. A note with a new name is a new card.
- In Obsidian, the properties and the tags come from the memory of Obsidian (`metadataCache`), so Pencils opens no note. A press opens the note, and not the details.
- The server reads the files below `OBSIDIAN_ROOT`, up to 10,000 in one place, and follows no link to another folder. Only an administrator adds or changes the list there.
- The folder of Pencils is not in a list, because its cards are in a project.
- A tag in the text of a note puts the note into a list, but the card shows only the tags of the properties. So a card has no word of the text.
- The tasks inside a note ("- [ ]") are not cards.
- The older connection "Obsidian folder" copies notes into one project and needs an ID in each note. It stays as it is.

### Changes that go back

- A data source of Jira or of notes has one more choice: **Allow changes** (`write: true` in its record). It is off at first, so a data source never changes its source without the word of a person.
- A card says which of its fields this person can change (`source.fields`). Each layout locks a card by its fields, so no layout needs code of its own.
- A change goes to `PATCH /api/projects/<data source>/tasks/<card>`, the same address as for a card of a project. The source gets it first. The answer is the card as the source then has it.
- It needs write access to the organisation of the data source. A change of an issue also needs the person who gave the token, because Jira writes the name of this person beside it.

Jira:

- Only the status goes to Jira. A status of Pencils is a group, and Jira has steps. If one step leads to the group, Pencils takes it. If more than one does, the person chooses a step in the details of the card. If none does, Pencils says so.
- Before a change, Pencils reads the issue again. If it is not the one that the person saw, the page shows the new one and nothing changes.
- The search of Jira can be behind a change, so Pencils reads the one issue and puts it into the copy.
- The dates are a plan that stays in Pencils. A drag in the Calendar plans the work of a person, and must not move a date of the company. It works without "Allow changes". It is in the record of the data source (`plan: { "<issue>": { start, due, start_time, due_time } }`), so each device has it. It holds the number of an issue and its dates, and no text of Jira. No dates are no plan: the due date of Jira shows again.
- A plan stays until a person clears it, also if its issue is not in the copy of this device: another person or device can have it. A data source with another address starts without plans, because each Jira has its own numbers.
- If two steps lead to one status, each one also shows its own name, for example "Done (Reject)".

Notes of Obsidian:

- Status, priority, start and due go to the properties of the note, through Obsidian (`processFrontMatter`). The property that the card shows is the one that changes. Its name stays, for example "deadline", and so does its form: a link, a time or the other values of a list. The text of the note stays.
- A page sends more than a person changed, for example both dates. A value that the card shows already does not go to the note, so a start such as "after the holidays" stays.
- The word for a new status is the one that most notes of this list use for its group, for example "finished". Words such as "cancelled" or "waiting" say more than the group, so Pencils never chooses them. Without a word, it is "To do", "In progress" or "Done". If the note has `done: true`, this changes too. A date in "completed" is no mark, and it stays.
- A server never writes into the notes, so they are read-only there.

Not in this step: a new issue or a new note from Pencils, the person, the tags, the title, and a change of many cards at once.

### Later

- A panel on Home that shows a saved view.
