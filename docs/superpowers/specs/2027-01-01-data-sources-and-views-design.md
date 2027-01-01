# Data sources and views: design

Owner request of 1 January 2027: data sources and views as in Grafana, with several sources in one view.

The first build had a second kind of project, the "saved view", with a list of its own in the sidebar. On the same day the owner asked for this instead: "I want to be able to set data sources in the settings […] And a new project selects multiple sources and can customise the views to show them." This document has the design after that request. Nothing of the first build was in a release.

## Words

- **Data source**: a source of cards or events. Each Pencils project is one. A calendar link, a Jira query and a list of notes are data sources too.
- **View**: List, Tree, Table, Kanban, Calendar, Timeline or Capacity, as before. Each view of a project shows the data sources that are on in it.
- **Connected source**: an older import of one project (Settings → Connections). It copies its items into the project.

## Where a person sets them

| Place | What it does |
|---|---|
| Settings → Data sources (organisation) | Adds, changes and deletes the calendars, the Jira queries and the lists of notes. Each row says how many projects use it |
| New project, step 2; Settings → Project sources | Chooses the sources of one project: a switch for each of the list, and "Off", "Open cards" or "All cards" for each other project |
| The Data sources menu in the bar of a view | Turns each source of the project, and its own cards, off and on in this view |
| The settings of the plugin in Obsidian | A button opens Settings → Data sources |

A new data source is on in no project, because it belongs to the organisation. A project always has its own cards.

## The record

The note of the project (`Projects/<id>/project.md`) has one more property.

```yaml
data_sources:
  - id: p-1a2b3c4d     # another project
    show: open         # open or all
  - id: ds-5e6f7a8b    # a calendar, a Jira query or a list of notes
    off: [kanban]      # the views that do not show it
  - id: p-9f8e7d6c     # the project itself, only while its own cards are off in a view
    off: [timeline]
```

The choice of a view is in the project, so it is the same for each person and on each device. Sources are not transitive: a project shows the own cards of another project, and not the sources of that project. A personal space is never a data source and has none.

## How it works

`server/source-join.js` holds all the rules. The HTTP server and the plugin's `dispatch.js` both call it, so the app and Obsidian do the same.

| Request | What a project with data sources does |
|---|---|
| `GET /projects/<id>` | Gives its own cards, and then the cards of each source that this person can open |
| `GET /projects/<id>/delta` | The cards that changed in it or in a source; "load all" if a card left or a project changed |
| A request for one card | A card has one address, in its own project, and the page uses that one |
| `POST /projects/<id>/tasks` | Makes the card in the project that the form names, else in this project |
| `GET /projects/<id>/events` | The events of its calendars |
| `/events?project=<id>` | Sends the changes of the project and of its sources |

The page gets all the cards one time. `public/source-join.js` gives each view its part of them: `state.tasks`, `state.config` and `state.data_sources` follow the open view.

### Statuses, types and fields

- A view shows each status of its sources, those of the project itself first. Projects with the same statuses share the columns.
- A status counts as done only if each project that has it says so. An open card is never shown as done.
- A change of a card follows the rules of its own project. The page offers only the statuses, the types and the people that the card's project has.
- The project itself decides what its views show: its card fields, its views and its default view.
- Own fields join by their ID. If two projects use one ID for different types, the columns and the filters leave the field out. The card still shows it.

### Access

- A person sees only the cards of the data sources that they can open. The page says how many it leaves out, without their names.
- A change needs write access to the card's own project. Access to the project that shows it is not enough.
- A person can choose only projects that they can open.
- A source that a person cannot open stays when they save the settings, unless they ask to take it out.

### What it does not do

- The manual order is only for the own cards, because the order of a card belongs to its project. The other cards come after them.
- Overview counts only the own cards, so the numbers of two projects never count one card twice.
- It copies no card. If a project is deleted, no card of another project is lost.

## Order of the work

1. Cards of other projects, in the app and in the plugin.
2. Calendar data sources: a secret iCal link, read-only.
3. Jira data sources, read-only.
4. Data sources from other notes in the vault.
5. Changes that go back to the source.
6. One list in Settings, the choice in a project, and the switches in each view.

## Data sources that are not projects

Steps 2 and 3 add data sources from other programs. All of them have the same three parts.

- **The record** has the name, the kind and the colour. A Jira query also has its address and its query there. It is in the note of the organisation: `data_sources: [{ id: "ds-…", kind, title, color }]`. So a person sets a data source up one time, and each project of the organisation can use it.
- **The secret** is the link of a calendar, or the e-mail and the API token of Jira. The server keeps it encrypted in `.pencils/data-source-links.json`. The plugin keeps it in Obsidian's store for secrets (`app.secretStorage`) on the device. No note and no answer of the server has it, so a second device needs it too.
- **The copy** is the data of the last read. The server has it in its memory. The plugin has it in IndexedDB on the device, and not in the vault, because Sync must not carry data of another program. A copy is fresh for 15 minutes. After an error the old copy stays, with the error beside it.

`server/data-sources.js` has the rules. `server/data-source-host.js` and `plugin/src/data-source-host.js` give it a request to the network and the two stores.

### Calendars

- An event is not a card. It has no status, and nobody can change it in Pencils. It shows only in the Calendar (Month, Week, Agenda, and one row in the Planner).
- The page asks for the events of the days that it shows: `GET /api/projects/<id>/events?from&to&zone`. The answer has each event on the clock of the person.
- Search finds an event by its name or its place. The filters are about the fields of cards, so they hide no event.
- `server/calendar-read.js` reads the iCalendar text. A repeat that it does not know shows its first date, and the page says how many of them there are.
- The server takes only https links to public addresses, also after a redirect. The plugin also takes the addresses of the person's own network, because the request comes from their device.
- A link is read before it is saved, so a wrong link is never saved.
- One answer can look at 2,000,000 days, and a date that needs a time zone costs as much as 50 of them. A file that asks for more gets an error, so it cannot stop the server.
- A time that the clocks skip moves on with them, as RFC 5545 says: 02:30 is then 03:30.

### Jira

- A data source is one query (JQL) with the account of one person. Pencils reads `/rest/api/3/myself` first, because Jira answers a wrong token with an empty list and not with an error. Then it reads up to 1,000 issues from `/rest/api/3/search/jql`.
- An issue is a card that is in no note. Its ID is `<data source>-<ID in Jira>`, and its project is the data source. The snapshot of the project has these cards with the others, so each view, filter and group works for them.
- Jira can have many statuses. Each one has a category, and the category gives the column: To do, In progress or Done. The card shows the name that Jira uses.
- Jira gives no start date in its own fields, so an issue has only a due date.
- Without "Allow changes", nobody can change an issue in Jira from Pencils. See "Changes that go back".
- A token goes only to the address that the person gave with it. If the address in the note changes, the data source asks for a token again. No token goes on after a redirect. Obsidian follows a redirect by itself and sends the token on, so Pencils first reads `/rest/api/3/serverInfo` without a token. The site must name itself there.
- A query reads what the account of the token can see. So only the person who gave the token can change the query with it. Another editor must give their own token.
- A read has up to 40 pages, and each text of an issue has a limit, because a faulty Jira can answer without an end.
- The API tokens "with scopes" of Atlassian use another address. Pencils does not read them yet, and the form says so.
- After a read with other issues, the store makes a new version (`announce`), and the open pages load the project again.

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
- A card says which of its fields this person can change (`source.fields`). Each view locks a card by its fields, so no view needs code of its own.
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

- A panel on Home that shows a view of a project.
