// Bundled guides work locally. External links are references, not loaded resources.
import { roadmap, shortWhen, fullWhen, took } from "./roadmap.js";
import { esc as escapeHtml } from "./escape.js";

// The Roadmap page: the requests under each status, done ones newest first, in reference tables.
const byId = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });
const roadmapWhen = (item, field) => {
  const value = item[field], basis = item[`${field}Basis`];
  return value ? `<time datetime="${escapeHtml(value)}" title="${escapeHtml(fullWhen(value) + (basis ? ` · ${basis}` : ''))}">${shortWhen(value)}</time>` : '<span title="Not recorded">—</span>';
};
const roadmapModel = item => item.model
  ? `<span class="roadmap-model" title="Main model for the code${item.modelBasis ? ` · ${escapeHtml(item.modelBasis)}` : ''}">${escapeHtml(item.model)}</span><span class="roadmap-effort" title="Effort setting of the model">${escapeHtml(item.effort || 'Not recorded')}</span>`
  : '<span title="No record of the model and effort">—</span>';
const roadmapTable = (items) =>
  items.length
    ? `<div class="help-table"><table class="roadmap-table"><thead><tr><th>ID</th><th>Request</th><th>Requested</th><th title="Recorded start time. In recovered history, it is the first response">Started</th><th>Done</th><th title="Time from Started to Done, with the plan, the queue and the tests">Took</th><th>Model / effort</th><th>Release</th></tr></thead><tbody>${items
        .map((i) => `<tr data-roadmap="${escapeHtml(i.id)}"><td>${escapeHtml(i.id)}</td><td>${escapeHtml(i.title)}</td><td>${roadmapWhen(i, 'requested')}</td><td>${roadmapWhen(i, 'started')}</td><td>${roadmapWhen(i, 'done')}</td><td title="${took(i.started, i.done) ? 'Total time, with the plan, the queue and the tests' : 'No record of the start time or the finish time'}">${escapeHtml(took(i.started, i.done) || '—')}</td><td>${roadmapModel(i)}</td><td>${escapeHtml(i.version || "")}</td></tr>`)
        .join("")}</tbody></table></div>`
    : "<p>Nothing here at the moment.</p>";
const roadmapArticle = {
  id: "roadmap",
  title: "Roadmap",
  group: "Pencils",
  summary: "",
  contents: false,
  sections: [
    { id: "in-progress", title: "In progress", html: roadmapTable(roadmap.filter((i) => i.status === "in progress").sort(byId)) },
    { id: "requested", title: "Requested", html: roadmapTable(roadmap.filter((i) => i.status === "requested").sort(byId)) },
    { id: "done", title: "Done", html: roadmapTable(roadmap.filter((i) => i.status === "done").sort((a, b) => String(b.version ?? "").localeCompare(String(a.version ?? ""), undefined, { numeric: true }) || byId(b, a))) },
  ],
  footer: "Changes with each release",
};

export const helpArticles = [
  {
    id: "start",
    title: "Help & guides",
    group: "Start here",
    summary:
      "Set up your workspace. Connect project data. Find your way in Pencils.",
    sections: [
      {
        id: "connect",
        title: "Put your project together",
        html: '<p>A project can show local cards with Obsidian notes, Jira Cloud issues and rows from a SharePoint Excel table. Each imported card keeps the identity of its source and a link to the original.</p><div class="help-cards"><a href="#help/integrations" data-action="help-article" data-id="integrations"><strong>Connect a project</strong><span>Use sources together and learn about sync.</span></a><a href="#help/obsidian" data-action="help-article" data-id="obsidian"><strong>Obsidian</strong><span>Open the same vault or import a separate folder.</span></a><a href="#help/jira" data-action="help-article" data-id="jira"><strong>Jira Cloud</strong><span>Choose issues with a query for the project.</span></a><a href="#help/excel" data-action="help-article" data-id="excel"><strong>SharePoint Excel</strong><span>Import rows from a named Excel table.</span></a><a href="#help/miro" data-action="help-article" data-id="miro"><strong>Import from Miro</strong><span>Copy a board into an editable Pencils canvas.</span></a></div>',
      },
      {
        id: "data-sources",
        title: "Data sources: several sources in one project",
        html: '<p>A project can show more than its own cards. A <strong>data source</strong> is another project, a calendar, a Jira query or a list of notes. Its cards and events show in List, Kanban, Calendar and the other views, beside the cards of the project.</p><ol><li>Add your calendars, Jira queries and note lists in <strong>Settings → Data sources</strong>. Each project of the organisation can then use them.</li><li>Choose the sources of a project in the step <strong>Data sources</strong> of a new project, or in <strong>Settings → Project sources</strong>. Another project shows its open cards or all its cards.</li><li>In a view, press <strong>Data sources</strong> in the bar (on a phone, open View options), and turn each source on or off. Each view keeps its own choice. It is the same for each person who uses the project.</li></ol><p>The cards stay where they are. A change goes to the card\'s own project, with the statuses, the people and the fields of that project. Use <strong>Filters</strong>, <strong>Group by</strong> or Kanban swimlanes to see one source at a time. A new card goes to the open project, and its Project field can give it to another one. The manual order is only for the cards of the open project. The Overview counts only these cards too. A person sees only the cards of the projects that they can open.</p><p><strong>Calendars.</strong> Choose <strong>Add a calendar</strong> and paste its iCal link. In Google Calendar, this is the secret address in iCal format. In Outlook, publish the calendar and copy the ICS link. In iCloud, share the calendar as a public calendar. The events show only in the Calendar. They are read-only, and Pencils reads them again after 15 minutes. Keep the link private: a person who has it can read the calendar.</p><p><strong>Notes of Obsidian.</strong> Choose <strong>Add a note list</strong> and give a folder, a tag, or both. A card takes the title, status, due, start, priority, assignee and tags from the properties of its note. In Obsidian, a press on the card opens the note. On a server, an administrator adds the list, and the server needs <code>OBSIDIAN_ROOT</code>.</p><p><strong>Jira Cloud.</strong> Choose <strong>Add a Jira query</strong>. Give it the address of your Jira, the e-mail of your Atlassian account, an API token without scopes, and a query (JQL). Ask your company first if it has a rule about tokens. The issues show as cards in each view. Kanban puts them into To do, In progress and Done, and each card shows its own status of Jira. Press an issue to see its details and to open it in Jira.</p><p>The dates that you give an issue are your plan. They stay in Pencils, and Jira does not get them. Clear them to see the due date of Jira again. To change the status too, turn on <strong>Send changes back</strong> in the form of the Jira query. A new status then goes to Jira, under the name of the person who gave the token, and only this person can change it. If Jira has more than one next step, press the issue and choose one. In Obsidian, a note list has the same switch: a new status, priority or date goes to the properties of the note. To get issues into a project with all their fields, <a href="#help/jira" data-action="help-article" data-id="jira">connect the project to Jira</a> instead.</p>',
      },
      {
        id: "line",
        title: "A card from one line",
        html: '<p>Write one line, and Pencils makes the card: <code>Garden bug: Fix the gate tomorrow 14:00-15:30 #tools</code>. This works in the inbox note of Obsidian and for text that an iPhone Shortcut sends.</p><div class="help-table"><table><thead><tr><th>Part</th><th>Where</th><th>Examples</th></tr></thead><tbody><tr><td>Project</td><td>Before a colon</td><td>The name or the key: <code>Garden:</code>, <code>GARD:</code></td></tr><tr><td>Type</td><td>Before a colon, alone or after the project</td><td><code>Bug:</code>, <code>Garden bug:</code></td></tr><tr><td>Date</td><td>At the end</td><td><code>today</code>, <code>tomorrow</code>, <code>Friday</code>, <code>3 February</code>, <code>2027-02-03</code></td></tr><tr><td>Time</td><td>At the end</td><td><code>14:00</code> (one hour), <code>14:00-15:30</code>, <code>2pm</code></td></tr><tr><td>Tags</td><td>Anywhere</td><td><code>#tools</code></td></tr></tbody></table></div><p>Each part is optional. A time without a date is today. A date without a year is the next one. Words such as “every Monday” or “next Friday” stay in the title, because Pencils does not know the day. Write a time before 7 in the morning with two digits or “am”: <code>06:30</code>, <code>6:30am</code>. To keep a date in the title, put a full stop after it.</p><p><strong>In Obsidian:</strong> choose a project in the settings of the plugin, at <strong>Inbox note</strong>. A line without a project goes there. Put the date and the time first if a Shortcut writes the line, for example <code>2026-12-30 14:05 Call Ada tomorrow</code>. Then “tomorrow” counts from that day. Without them, it counts from the last change of the note.</p><p><strong>With a capture token:</strong> the token adds cards to one project only, so the name of another project stays in the title. “Today” is the day on the clock of the server, or of the phone if the Shortcut sends its time as <code>at</code>. Make a token in <strong>Settings → Account &amp; phone</strong>.</p>',
      },
      {
        id: "line-entry",
        title: "An entry from one line",
        html: '<p>A line with the name of a <strong>tracker</strong> and a value goes into that tracker: <code>Weight: 71.4 kg</code>. This works in the inbox note of Obsidian and for text that an iPhone Shortcut sends.</p><div class="help-table"><table><thead><tr><th>Part</th><th>Examples</th></tr></thead><tbody><tr><td>One value, with or without its unit</td><td><code>Weight: 71.4 kg</code>, <code>Cat food: 40</code></td></tr><tr><td>More values, with a comma between them</td><td><code>Workout: Run, 35 min, 5.2 km</code></td></tr><tr><td>A tracker with no field</td><td><code>Stretch: done</code></td></tr><tr><td>A note, after the values</td><td><code>Cat food: 40 g, all of it</code></td></tr><tr><td>A day and a time, at the end</td><td><code>Weight: 71.4 kg 07:12</code>, <code>Cat food: 40 g yesterday 18:30</code></td></tr></tbody></table></div><p>Without a day and a time, the entry has the time of the line. Leave out the year of a tracker if you want. The first entry of a new year starts the tracker of that year. Write the name of a field before a text or before a number without a unit: <code>Workout: Place: Lake, Time: 35</code>.</p><p><strong>Pencils does not guess, and it does not lose a line.</strong> The line becomes a card if:</p><ul><li>no tracker has this name, or more than one has it. Write the project first to say which one: <code>Home cat food: 40 g</code>.</li><li>a project or a card type has this name too.</li><li>the line has no value, or a value with a different unit.</li><li>the day or the time is later than now, because that is a plan: <code>Workout: Run tomorrow</code>.</li><li>a day or a time comes after a note or a text, because it can be a part of these words: <code>Cat food: 40 g, same as yesterday</code>. Write it after a number or a choice.</li><li>a note or a text has words such as “2 days ago” or “last Monday” inside.</li><li>the same entry is there already.</li><li>the line has more text below it.</li><li>the tracker is in the archive, is full, or shows a week, such as a meal plan.</li></ul><p><strong>With an iPhone Shortcut:</strong> the token reaches the trackers of its project only. Add a text field <code>at</code> to the JSON body, and set it to the Current Date in the format ISO 8601 with its time. Without this field, the entry has the time of the server, and the clock of a server can show a different hour.</p>',
      },
      {
        id: "trackers",
        title: "Trackers: a weight, a workout, a habit",
        html: '<p>A tracker is a card that holds entries over time. You say what an entry holds. Thus one kind of card is good for a weight, a workout, a medicine, a habit or the rain in your garden.</p><ol><li>Choose <strong>New → Tracker</strong>. Start from Empty, from an example such as Weight or Workout, or from one of your own trackers.</li><li>Give the fields of an entry. A field is a <strong>Number</strong> with a unit, a <strong>Choice</strong> (<code>Run, Swim</code>), a <strong>Scale</strong> (<code>1-5</code>) or a <strong>Text</strong>. With no field, an entry only says that you did it.</li><li>Choose what the card shows: a <strong>Line</strong> with its trend, a <strong>Total</strong> for each day, week or month, the <strong>Days</strong> with an entry, or a <strong>Week</strong> to plan. A goal is optional.</li></ol><p>Press <strong>Log</strong> in the card, or on <strong>Overview</strong>, where each tracker of the project has a tile. The form has your last values. <strong>Undo</strong> takes the entry back. You can also write one line in the inbox note, such as <code>Weight: 71.4 kg</code>. Press an entry in the card to change or delete it. To change the tracker, press the button at the left of Log in its card.</p><p><strong>In the Calendar</strong>, Week, Planner and Agenda have one line for each tracker and day, such as <code>Cat food 100 g, 3×</code>. Press it to see the entries of that day, to change one or to add one. Today has a <strong>Log</strong> line for each tracker without an entry. <strong>New</strong> has a Log for each tracker too, the last used one first. A project that shows this project has these lines and logs into the same trackers.</p><p><strong>A tracker for each year</strong>: write the year at the end of its name, such as <code>Cat food 2027</code>. The first entry of 2028 then starts <code>Cat food 2028</code>, with the same fields and the same goal. Overview shows only the tracker of now, and the old ones stay in the list of cards. Without a year, one tracker has all the years.</p><p><strong>Many things in one tracker</strong>, such as all your exercises: make the first choice a field <code>Exercise</code> with up to 60 options. Then add <code>Load</code> in kg and <code>Reps</code> as a text. When you have logged two of them, choose the exercise above the chart. The line, the numbers and the list are then about it. Log starts with the values of the last entry of that exercise. A scale and a text with words start empty. A goal for a total is for all the exercises together. Write all the sets of one load as one entry, such as <code>12/12/10</code>.</p><p><strong>A meal plan</strong>: start the tracker from <strong>Meal plan</strong>. It has a place for breakfast, lunch and dinner of each day, and you can add <code>Snack</code> or remove a meal in its form. The week is at the top of Overview. Press a place, write the meal and press Enter: the next empty place opens. Your earlier meals come below the text. <strong>Copy last week</strong> fills only the empty places from today. Drag a meal to another day. On a phone, hold it first. Write <code>[[Lentil soup]]</code> to open the recipe, a document of the project, from the plan. Each day is one line in the file, such as <code>- 2027-01-09 Lunch: Rice, beans, Dinner: [[Lentil soup]]</code>.</p><p><strong>The trend</strong> follows your values slowly, so one high or low day does not move it much. Entries of one day count together, as their mean. The change, such as the one in 7 days, is the change of the trend.</p><p><strong>In the file</strong>, each entry is one line of the card text. You can write these lines yourself, in Pencils or in Obsidian:</p><pre><code>- 2027-01-01 07:12 80.6 kg, late dinner\n- 2026-12-28 18:30 Kind: Run, Time: 35 min, Distance: 5.2 km, easy\n- 2027-01-01 21:00 done, chapter 3</code></pre><p>With one field, the line has only the value. With more fields, write each name before its value. The time and the note are optional. Pencils does not guess: the card tells you about a line that it cannot read, such as one with a different unit. Pencils shows what you log. It gives no health advice.</p><p>A tracker has no status. <strong>Settings → Card types</strong> has a box for each type that says if its cards have a status.</p>',
      },
      {
        id: "everyday",
        title: "Everyday help",
        html: '<p>Find <a href="#help/sync" data-action="help-article" data-id="sync">sync problems</a>, <a href="#help/shortcuts" data-action="help-article" data-id="shortcuts">keyboard shortcuts and local access</a>, <a href="#help/tables" data-action="help-article" data-id="tables">Tables documents</a>, and <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a> in the sidebar. Search looks through all guide text. Use Back and Forward of the browser to go to earlier articles and project views.</p><p>These guides describe the features that Pencils has. We checked the documentation of each provider on 17 October 2026. Check live consent, account permissions and Microsoft tenant policies with your own accounts.</p>',
      },
    ],
  },
  {
    id: "tables", title: "Tables documents", group: "Documents",
    summary: "Use worksheets, formulas, formats and CSV files in your Markdown vault.",
    sections: [
      { id: "create", title: "Create and edit a table", html: '<p>Choose <strong>New → Table</strong>. New worksheets start with 100 rows. A Table is a document with one or more worksheets. It is not the same as Tasks → Table, which lists project cards. On touch screens, tap a cell to select it. Tap it again to edit it. On a desktop, double-click the cell or press F2. The formula bar edits the selected cell. Press Enter to apply the change. Press Escape to cancel it.</p><p>Arrow keys move between cells. Shift selects a range. Tab moves to the side. Ctrl/⌘ Z is Undo. You can copy ranges from other spreadsheets and paste them. The + beside the worksheet tabs adds a sheet. Worksheet options renames or deletes it.</p><p>Like a document, a Table has three views in Document tools (or the tray of the Documents tab on touch screens): <strong>Live preview</strong> shows the values. <strong>Source</strong> shows what each cell holds, such as its formula. <strong>Reading</strong> shows the values with nothing that edits them. Ctrl/⌘ E switches Source on and off.</p>' },
      { id: 'inline', title: 'Tables inside Markdown documents', html: '<p>Choose <strong>Insert → Table</strong> in a Markdown document. Pick a blank table or a saved layout. Use the + on the right to add a column, and the + below to add a row. The horizontal-width icon changes between text wrap and sideways scroll.</p><p>Row and column handles select every cell in that row or column. Drag a handle to change the order. On touch screens, hold it first. Shift-click another handle to extend a selection, or use <strong>Table options → Select cells</strong> with coordinates such as A1:C3. The header is row 1 in these coordinates. Format the selection together, merge it, or delete rows and columns from Table options. Press Delete on a selected handle to remove that row or column. A merge keeps all selected text. Select a merged cell to unmerge it. Press Ctrl/⌘ Z to get changes back.</p><p>The document toolbar adds checklists, quotes, code blocks and other rich content inside a cell. <strong>Table options → Save table layout</strong> keeps the headers, alignment and merges in a Markdown document under Templates/Tables. Body content is optional. Simple tables stay pipe tables. Merges and block content use HTML table markup in the same Markdown file.</p>' },
      { id: "split", title: "Two documents together", html: '<p>On desktop or iPad, open Document tools → Split side by side (or Split top and bottom). Each pane has a file picker. Search file names, folders or #tags. You can also filter to documents, Tables, open files or bookmarks. Choose a Markdown or Table document in each pane. When you change one pane, the other editor and its Undo history stay. Each editor saves on its own. Drag the divider to change the size. When the divider has the focus, arrow keys change the size and Home resets it. Swap documents changes their places. Close split goes back to one pane. Close first pane keeps the second document open. Phones show one editor at a time.</p>' },
      { id: "formulas", title: "Values and formulas", html: `<p>Begin formulas with <code>=</code>, for example <code>=B2*C2</code>, <code>=SUM(D2:D20)</code>, <code>=AVERAGE(B2:B10)</code> or <code>=IF(B2&gt;100,"Over","OK")</code>. Refer to another sheet with <code>=Rates!A1</code>, or <code>='Project budget'!B2</code> when its name has spaces. Relative references move when you copy them. <code>$B$2</code> stays fixed.</p><p>Numbers, TRUE/FALSE, ISO dates such as 2026-11-02, and text stay different values. An apostrophe at the start keeps a value as you type it. A number with zeroes at the start stays text. A formula that is not correct shows a spreadsheet error. Formulas run on your device with the Univer engine that Pencils includes. No cloud account is necessary. <a href="/vendor/sheets/THIRD_PARTY_LICENSES.txt" target="_blank" rel="noopener">Spreadsheet engine licences</a>.</p>` },
      { id: "format", title: "Format, sort and filter", html: '<p>The toolbar sets font, size, bold, italic, underline and strikethrough. To format only some words, select them while you edit a cell. Cell format has number/currency/percentage/date formats, alignment, text wrap, colours and borders. Drag a row or column header to move it. On touch screens, hold it first. Shift-click another header to select a run of rows or columns. On touch screens, use the Select rows/Select columns menu of the header. Format, move, hide or delete that selection together. Its dropdown also renames a single row or column. Custom names appear beside the row number or column letter. Thus you can still use A1 references in formulas. Rows and columns also changes the size of the worksheet or shows hidden rows and columns. Drag a header edge to change its size. Freeze rows and columns keeps up to five of each in view when you scroll.</p><p>Sort worksheet sorts complete rows by a chosen column and can keep the first row as headings. Filter worksheet shows the rows that have your text in the selected column. The first row stays in view. Clear filters removes the filter. Hidden rows stay hidden. Clear filters before you move columns.</p><p>Select a cell range and use Merge or unmerge cells. A merge keeps the top-left value. Pencils asks you before it removes other values. Undo gets them back. Use the same button to unmerge cells. Unfreeze a boundary before you merge across it.</p>' },
      { id: "csv", title: "Import and export CSV", html: '<p>Open <strong>Document tools → Import CSV</strong>, select a CSV/TSV file, check its delimiter and preview, then Import worksheet. It adds a worksheet and keeps the sheets that are there. A value that starts with = imports as text, unless you turn on formulas for the import. Export CSV downloads the active worksheet. CSV does not keep formats or more than one worksheet. You can export CSV from Excel or Google Sheets and import it here.</p>' },
      { id: "vault", title: "Files, history and size", html: '<p>The document stays a Markdown file with a readable preview and a link to immutable JSON snapshots in its tables folder. The JSON holds worksheets, formulas and formats. An edit of the Markdown preview does not edit cells. Keep these files together when you move or back up a vault.</p><p>Page versions restores the document and its spreadsheet snapshot. Trash keeps the document for 30 days. A save that did not work stays in the recovery queue of the browser. Pencils checks the document revision when two edits come at the same time.</p><p>The first release is for worksheets of up to 1,000 rows. The file limits are up to 20 sheets, with 10,000 rows and 200 columns in each sheet. A document can have at most 100,000 cells with values and 1.5 MB of data. These limits do not guarantee speed.</p>' },
    ],
  },
  {
    id: 'embeds', title: 'Embed documents', group: 'Documents',
    summary: 'Show a document, section, worksheet or cell range inside another Markdown document.',
    sections: [
      { id: 'insert', title: 'Insert an embed', html: '<p>In a Markdown document, choose <strong>Insert → Embed document</strong>, or type <code>/Embed</code> and choose Embed document. Select the source. Then select the whole document or a heading. A heading includes its subsections and stops before the next heading at the same level.</p><p>Embeds appear in Live preview and Reading. They are read-only. Press the source name to open and edit it. When the source changes, the embed changes too. If a source or section is not there, the embed shows a message. A circular reference stops, and the document does not freeze.</p>' },
      { id: 'markdown', title: 'Markdown references', html: '<p>Embeds use <a href="https://help.obsidian.md/embeds" target="_blank" rel="noopener noreferrer">Obsidian-style references</a>. You can type a title or file path directly:</p><pre><code>![[Project brief]]\n![[Project brief#Goals]]\n![[Project brief#Goals#Next steps]]\n![[Project brief#^summary]]</code></pre><p>For a block reference, add <code>^summary</code> at the end of its paragraph. For a list or quote, put its block ID on a separate line after the block. The picker writes the name of the file. When you rename a document in Pencils, its embeds and links in the project get the new name. References stay in the Markdown file. The host file does not save a copy of the source.</p>' },
      { id: 'tables', title: 'Tables, worksheets and ranges', html: '<p>Choose a Table in the same picker, then all worksheets or a single worksheet. An optional A1 range, such as <code>B2:D12</code>, limits the preview. Whole-workbook embeds have worksheet tabs. Formulas, rich text, cell format and merged cells use the saved spreadsheet data; the preview scrolls in its own area and draws only the rows and columns in view.</p><p>Pencils Table references name the worksheet and optional range after <code>#</code>:</p><pre><code>![[Budget]]\n![[Budget#Costs]]\n![[Budget#Costs!B2:D12]]</code></pre><p>Press the source name to open that worksheet and select its cells. Keep the source Table’s Markdown and JSON data together when you move or back up the vault.</p>' },
    ],
  },
  {
    id: "integrations",
    title: "Connect a project",
    group: "Project integrations",
    summary:
      "Combine Obsidian, Jira Cloud and SharePoint Excel in one project, with a separate connection for each source.",
    sections: [
      {
        id: "steps",
        title: "Add your first source",
        html: '<ol><li>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. Source connections work with automatic local administrator sign-in. With account sign-in, they work for a signed-in administrator.</li><li>Open the project, then <strong>Settings</strong> at the bottom of the sidebar.</li><li>Choose <strong>Connections → Add a source</strong>.</li><li>Choose the provider and name the source. Enter its folder, Jira query or workbook details. At first, leave the optional write capabilities off.</li><li>Save the source. For Jira and Excel, choose <strong>Connect</strong>. Then complete sign-in and consent.</li><li>Choose <strong>Preview mapping</strong>. Check the fields and values. A preview creates no cards.</li><li>Choose <strong>Sync now</strong>. Open Tasks → List, Tree, Table or Kanban to see imported records with local cards. Add them to Boards with the card picker or with <strong>Update plan</strong> of a Project frame.</li><li>If you want a read every five minutes while the server runs, choose <strong>Turn on auto sync</strong>.</li></ol>',
      },
      {
        id: "mixed",
        title: "Use several sources together",
        html: "<p>Repeat Add a source in the same project, for example “Argus notes”, “Argus Jira” and “Argus delivery workbook”. Each has its own scope, field mapping and sync controls. Records with the same title from different sources stay separate. Pencils does not merge them. Use related-record links when they are for the same work.</p><p>You can edit the assignee, status, priority and dates in Pencils. After you change them, they stay in Pencils at each later sync. The title and type still follow the source. Your description, comments, dependencies and related-record links also stay local. Publication is optional. It is a separate action that you review. Pencils does not send your local notes by itself.</p>",
      },
      {
        id: "mapping",
        title: "Map fields and values",
        html: '<p>Field mappings connect Pencils fields to source properties or Excel columns. A blank mapping uses the same name. Imported fields are <code>title</code>, <code>type</code>, <code>status</code>, <code>priority</code>, <code>assignee</code> and <code>due</code>. Jira already gives these standard names. Use value mappings for its labels.</p><p>For the default workflow, use this example. Change it to the exact labels of your source and the identifiers of your project:</p><pre><code>{\n  "status": {\n    "To Do": "todo",\n    "In Progress": "in-progress",\n    "Done": "done"\n  },\n  "type": {\n    "Task": "task",\n    "Story": "story",\n    "Bug": "bug"\n  },\n  "priority": {\n    "Highest": "urgent",\n    "High": "high",\n    "Medium": "medium",\n    "Low": "low"\n  }\n}</code></pre><p>A choice with no mapping can get the project default. Thus check the preview. Due dates must be <code>YYYY-MM-DD</code> text. These imports do not make source hierarchies, custom-field editors, attachments or source comment threads again.</p>',
      },
      {
        id: "permissions",
        title: "What each connection can do",
        html: '<div class="help-table"><table><thead><tr><th>Source</th><th>Read</th><th>Optional publication</th></tr></thead><tbody><tr><th>Obsidian folder</th><td>Notes with stable IDs and the checklist blocks that you select.</td><td>Note title, assignee and status. Checklist title and completion only.</td></tr><tr><th>Jira Cloud</th><td>Issues that match the JQL and that your account can open.</td><td>Create, edit title, assign, transition or comment.</td></tr><tr><th>SharePoint Excel</th><td>Rows from a named .xlsx table.</td><td>Read-only. Edit the original workbook.</td></tr></tbody></table></div><p>After the first source, only the source owner and workspace administrators can see the project. Imported files and backups are also on disk. There, the permissions of the file system apply. Disconnect removes the credentials. It keeps imported cards and local notes.</p>',
      },
    ],
  },
  {
    id: "miro",
    title: "Import from Miro",
    group: "Project integrations",
    updated: "21 October 2026",
    summary:
      "Copy a Miro board into an editable Pencils canvas. This is a one-time import. Later changes stay separate.",
    sections: [
      {
        id: "steps",
        title: "Import a board",
        html: '<ol><li>Open your project and choose <strong>Boards</strong> in the top navigation.</li><li>Press the open <strong>Boards</strong> tab and choose <strong>New board → Import from Miro</strong> in the board list.</li><li>Choose <strong>Connect Miro</strong> and complete sign-in. If that button is not available, expand <strong>Use an access token</strong> and follow the token steps below.</li><li>Paste the <strong>Miro board link or ID</strong>, or choose <strong>Browse available boards</strong>. Select <strong>Load board</strong>.</li><li>Choose <strong>New board</strong> or <strong>Current canvas</strong>. Then review the card and frame options. The preview shows the layout, object counts and conversion notes.</li><li>If you change an option, select <strong>Update preview</strong>. Read the conversion notes, then select <strong>Import</strong>.</li><li>Select <strong>Open imported canvas</strong> to close the report and use the imported content.</li></ol><p>You must have internet access and access to the source board in Miro. You must also have permission to edit the Pencils project. The importer reads a board link directly. It does not accept Miro <code>.rtb</code> backup files. Pencils saves the result as a <code>.canvas</code> file in your vault.</p>',
      },
      {
        id: "token",
        title: "Connect with an access token",
        html: '<p>Use this option when your Pencils server has no Miro sign-in.</p><ol><li>In Miro, open <strong>Settings → Your apps</strong> and create or select an app. To create an app, you must have a Developer team in Miro.</li><li>Turn on the <code>boards:read</code> permission. Then save the app settings.</li><li>Choose <strong>Install app and get OAuth token</strong>. Select a team that can open the source board. Then choose <strong>Install &amp; authorize</strong>. Copy the access token.</li><li>In Pencils, expand <strong>Use an access token</strong>. Paste the token into <strong>Miro access token</strong>. Choose <strong>Connect with token</strong>.</li></ol><p>For the Miro setup screens, see the <a href="https://developers.miro.com/docs/rest-api-build-your-first-hello-world-app" target="_blank" rel="noopener noreferrer">official app and token guide ↗</a> and <a href="https://developers.miro.com/reference/scopes" target="_blank" rel="noopener noreferrer">permission scopes ↗</a>. Only read access is necessary.</p><p>Pencils keeps the token in server memory for up to 30 minutes. It clears the connection after an import or after <strong>Disconnect</strong>. This clears the Pencils session. It does not uninstall the app from Miro.</p>',
      },
      {
        id: "options",
        title: "Choose what to import",
        html: '<ul><li><strong>Destination:</strong> start a new canvas or add to the current canvas. A second import into the same canvas adds new source objects. It keeps earlier imports and local edits, and it does not refresh them.</li><li><strong>Frames to import:</strong> keep Whole board selected, or clear it and select frames. The import includes the nested contents.</li><li><strong>Cards:</strong> keep them as draft cards on the board. As an alternative, choose Create project cards to add local Markdown cards to the project.</li><li><strong>Card type and status:</strong> choose the defaults for imported cards. Priority starts at Medium. The import copies the descriptions and dates that there are.</li><li><strong>Match assignees:</strong> review the matches to the project’s people. A person with no match gets no assignment.</li></ul><p>A preview creates no project content, also when you load or update it. Select <strong>Import</strong> to save the reviewed result. The source Miro board stays unchanged.</p>',
      },
      {
        id: "conversion",
        title: "What carries over",
        html: '<div class="help-table"><table><thead><tr><th>Miro content</th><th>Result in Pencils</th></tr></thead><tbody><tr><th>Sticky notes, text, supported shapes and frames</th><td>Editable objects with their positions and the styles that Pencils supports.</td></tr><tr><th>Cards and app cards</th><td>Draft cards or project cards. App integrations do not come with them.</td></tr><tr><th>Connectors</th><td>Arrows between imported objects. These do not create card dependencies.</td></tr><tr><th>Images, GIFs and supported documents that you can open</th><td>Local attachments and board objects.</td></tr><tr><th>Embeds and unsupported items returned by Miro</th><td>Links or labelled placeholders at their original positions.</td></tr></tbody></table></div><p>The import does not make comments, native tables/grids or freehand strokes again. The Miro API can leave out objects that it does not support. Fonts, transparency, text wrap and arrow paths can be different. Check the conversion notes before you import. For content that the API cannot give, use separate image or CSV exports.</p>',
      },
      {
        id: "troubleshooting",
        title: "If the import needs attention",
        html: '<ul><li><strong>Cannot connect:</strong> use local automatic sign-in, or sign in to a Pencils account that can change the project. For Miro sign-in, let the browser open its popup. If the server has no Miro sign-in, use an access token.</li><li><strong>Board not there or access denied:</strong> check the Miro account, team and app permissions. Browse available boards lists only the first 50. To load a different board that you can open, paste its link.</li><li><strong>Connection or preview expired:</strong> connect again. Then load the board again. Import sessions and previews last up to 30 minutes.</li><li><strong>Import is off or the destination changed:</strong> select <strong>Update preview</strong>. An empty result can mean that the canvas already has the selected objects.</li><li><strong>Rate limit:</strong> wait for the time that the error shows. Then try again.</li><li><strong>Board too large:</strong> each source read takes up to 9,500 objects and 19,000 connectors. First split a larger source into smaller Miro boards. You can select frames only after the source loads. The media limit is 10 MB for each file and 50 MB for each preview. The destination canvas must also have sufficient space.</li></ul>',
      },
      {
        id: "setup",
        title: "Turn on Connect Miro on your server",
        html: '<p>For administrators: create a Miro OAuth app with <code>boards:read</code>. Register the exact callback <code>APP_ORIGIN/api/miro-callback</code>. Set <code>MIRO_CLIENT_ID</code>, <code>MIRO_CLIENT_SECRET</code> and <code>APP_ORIGIN</code> in the private server environment. Then recreate or restart the service. The callback must use HTTPS or localhost. Before you connect, open Pencils at that same origin.</p><p>The access-token option works without these OAuth settings. See <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a> for deployment and account settings. See <a href="https://developers.miro.com/docs/getting-started-with-oauth" target="_blank" rel="noopener noreferrer">Miro’s OAuth guide ↗</a> for app configuration.</p>',
      },
    ],
  },
  {
    id: "setup",
    title: "Server setup",
    group: "Project integrations",
    summary:
      "Before you connect sources, prepare accounts, a callback address and the server configuration.",
    sections: [
      {
        id: "accounts",
        title: "Choose local sign-in or accounts",
        html: "<p>For one user on a computer or a trusted local network, set <code>AUTH_MODE=local</code> and <code>LOCAL_USER_NAME=George</code> in your private <code>.env</code>. Then run <code>docker compose up -d --no-build --force-recreate pencils</code>. Connections from the computer or the private network open as George with administrator access, also for integrations. Settings shows the current identity. This mode trusts access from the local network. Behind a public reverse proxy, use account sign-in.</p><p>For a personal installation with no login screen on all connections, also through Tailscale, set <code>AUTH_MODE=single-user</code> and keep <code>LOCAL_USER_NAME=George</code>, then recreate the service. Integrations continue to work. A person who can get to the server has full access to the workspace. If you change to account sign-in later, the password accounts stay.</p><p>For accounts with passwords, create an administrator on the server before you turn on account sign-in. With Docker, run these commands in a Bash terminal in the installation folder:</p><pre><code>read -rs -p 'Admin password (12+ characters): ' PENCILS_ADMIN_PASSWORD\nprintf '\\n'\nprintf '%s' \"$PENCILS_ADMIN_PASSWORD\" | docker compose exec -T pencils node server/account.js admin\nunset PENCILS_ADMIN_PASSWORD</code></pre><p>Set <code>AUTH_MODE=required</code> in your private deployment environment. Restart with <code>docker compose up -d</code>. Then sign in as <code>admin</code>. For native Node, pipe the password to <code>node server/account.js admin</code> with the same <code>VAULT_PATH</code>. A change of authentication applies to each device that uses the installation.</p>",
      },
      {
        id: "address",
        title: "Choose a callback address",
        html: "<p>Set <code>APP_ORIGIN</code> to the address that you open. Include its port if necessary. Cloud connections must use HTTPS with a certificate that the device trusts, or localhost for development. Plain LAN HTTP works for local use of the workspace, but not for cloud callbacks. Register these exact URLs with your own origin:</p><pre><code>https://pencils.example.test/api/source-callback/jira\nhttps://pencils.example.test/api/source-callback/excel</code></pre><p>Before you choose Connect, open Pencils at that same origin. A localhost callback points to the device that signs in. Thus you cannot use it to sign in from an iPad to a server on another computer.</p>",
      },
      {
        id: "environment",
        title: "Configure only the providers you use",
        html: '<pre><code>AUTH_MODE=required\nAPP_ORIGIN=https://pencils.example.test\nCOOKIE_SECURE=true\n\nJIRA_CLIENT_ID=your-client-id\nJIRA_CLIENT_SECRET=your-client-secret\n\nMS_CLIENT_ID=your-application-client-id\nMS_CLIENT_SECRET=your-client-secret-value\nMS_TENANT=your-directory-tenant-id</code></pre><p>Keep the real secrets in the private environment of the server or in a deployment file that Git does not track. Never put them in cards or source mappings. Docker Compose gives these variables to the app. After a change, recreate the service. With native Node, export them to the server process and restart it.</p><p>For a separate Obsidian vault, follow the <a href="#help/obsidian" data-action="help-article" data-id="obsidian">folder mount instructions</a>. Pencils encrypts the stored OAuth tokens with <code>.pencils/source-key</code>. Keep that key in a full backup of the installation. A normal vault export does not replace this backup.</p>',
      },
    ],
  },
  {
    id: "obsidian",
    title: "Obsidian",
    group: "Project integrations",
    summary:
      "Open Pencils' own Markdown vault, use one project in the plugin and in the app, or import a separate Obsidian folder.",
    sections: [
      {
        id: "same-vault",
        title: "Option 1: open the same vault",
        html: '<ol><li>Find the host folder that <code>VAULT_PATH</code> names. Usually it is the <code>vault</code> folder of the installation. In the Docker container, its path is <code>/data</code>.</li><li>In the vault switcher of Obsidian, choose <strong>Open folder as vault</strong> and select that host folder.</li><li>Search for a card, a document or a board by its title: the title is the name of its file. The file of a card has the ID of the card first, for example <code>Projects/Garden/tasks/GARD-12 Dig the beds.md</code>. The name follows when you change the title in Pencils.</li><li>Edit Markdown or valid YAML properties, but keep the IDs and project references. You can give a file or a folder another name. Pencils finds it by its ID, and then keeps your name. Do not copy the file of a card or a document. Two files with one ID give an error until you remove one. External changes appear when Pencils can refresh safely.</li></ol><p>Shared files do not use a data-source connection or OAuth. Do not also import these card files into the same project as an Obsidian source, because that makes duplicates. Another device must get the files through your own file sync. The Pencils website does not move a vault into Obsidian.</p><p><a href="https://help.obsidian.md/manage-vaults" target="_blank" rel="noopener noreferrer">Obsidian: manage vaults ↗</a></p>',
      },
      {
        id: "both",
        title: "Option 2: one project in the plugin and in the app",
        html: '<p>With the Pencils plugin in Obsidian, the app can open the same projects from the same files. Obsidian and the app must run on one computer.</p><ol><li>Update the plugin to the version of the app, and start Obsidian one time.</li><li>In <code>.env</code>, set <code>OBSIDIAN_VAULT</code> to the path of the vault, and <code>OBSIDIAN_FOLDER</code> to the folder of Pencils in it, for example <code>Pencils</code>.</li><li>Run <code>docker compose up -d</code>.</li></ol><p>The app then shows these projects with its own projects. A change on one side shows on the other side in approximately one second. The app sees only this folder, and nothing else of the vault.</p><p>If the folder is not there, the app says so. Your other projects still work. If the disk of the vault comes after the start of Docker, restart the app. With an older plugin, the app shows the projects but does not change them.</p>',
      },
      {
        id: "folder",
        title: "Option 3: import a separate notes folder",
        html: '<p>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. For native Node, set <code>OBSIDIAN_ROOT=/absolute/path/to/your/vault</code>. For Docker, add a read-only bind mount in <code>compose.override.yaml</code>:</p><pre><code>services:\n  pencils:\n    volumes:\n      - "/absolute/path/to/your/vault:/obsidian:ro"</code></pre><p>Set <code>OBSIDIAN_CONTAINER_ROOT=/obsidian</code> in the deployment environment, then run <code>docker compose up -d</code>. Keep the Pencils data mount that you have. The process must have read permission for the selected folder.</p><p>In <strong>Settings → Connections → Add a source</strong>, select <strong>Obsidian folder</strong>. Set Folder to a path from the root, such as <code>Projects/Argus</code>. Set Stable note ID property to <code>id</code>. Set Obsidian vault name to the name on your device.</p>',
      },
      {
        id: "notes",
        title: "Prepare notes and checklists",
        html: '<p>Each imported note must have a stable ID that is not empty. The ID must be unique in the selected folder. Do not change it when you rename or move the note in that folder. Add these properties at the top:</p><pre><code>---\nid: argus-requirements-001\ntitle: Review the requirements\ntype: task\nstatus: todo\npriority: medium\nassignee: George\ndue: "2026-10-30"\n---\nNotes and context stay here.\n\n- [ ] Review the API contract ^review-api</code></pre><p>To import that checklist item as one more card, turn on <strong>Include checklists that opt in</strong>. The note must have its ID, and each item must have a stable <code>^block-id</code>. Pencils does not import a checkbox that has no block ID. It also imports the note itself.</p><p>Save. Choose <strong>Preview mapping</strong>. Then choose <strong>Sync now</strong>. Map different property names in Field mappings. <a href="https://help.obsidian.md/properties" target="_blank" rel="noopener noreferrer">Obsidian: properties ↗</a>.</p>',
      },
      {
        id: "writes",
        title: "Permissions and limits",
        html: '<p>For imports, read-only access to the files is sufficient. The optional Edit, Assign and Transition publish the title, assignee or status of a note. For these, you must make the mount writable. For checklist blocks, you can change only the title and todo/done. You cannot create notes or publish comments.</p><p>A write keeps the note body and the other YAML. It checks the imported revision and keeps a backup of the earlier file. After external edits, sync before you publish. Limits: 10,000 Markdown files, 50 MB total, 2 MB per file. Pencils skips hidden files and symlinks, and it does not run Obsidian plugins.</p><p><strong>Open in source</strong> uses an Obsidian URI. Thus the device that opens it must have Obsidian and that vault. <a href="https://help.obsidian.md/uri" target="_blank" rel="noopener noreferrer">Obsidian: URI links ↗</a>.</p>',
      },
    ],
  },
  {
    id: "jira",
    title: "Jira Cloud",
    group: "Project integrations",
    summary:
      "Import a set of Jira issues that you choose. If you want, publish some changes after you review them.",
    sections: [
      {
        id: "oauth",
        title: "Prepare the OAuth app",
        html: '<p>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. For your own deployment, configure an OAuth 2.0 (3LO) integration in the <a href="https://developer.atlassian.com/console/myapps/" target="_blank" rel="noopener noreferrer">Atlassian developer console ↗</a>. Under Authorization, turn on OAuth 2.0. Register your exact <code>APP_ORIGIN/api/source-callback/jira</code> callback.</p><p>Under Permissions add Jira platform scopes <code>read:jira-work</code> and <code>read:jira-user</code>. Pencils also asks for <code>offline_access</code> for refresh tokens. Set <code>JIRA_CLIENT_ID</code> and <code>JIRA_CLIENT_SECRET</code> on the server. Then restart it.</p><p><a href="https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/" target="_blank" rel="noopener noreferrer">Atlassian: OAuth setup and distribution guidance ↗</a>. For a distributed integration, use one OAuth app that the developer manages. The Atlassian guidance does not let you ask each customer for their own app or API token.</p>',
      },
      {
        id: "connect",
        title: "Connect the site and choose issues",
        html: "<ol><li>Add a <strong>Jira Cloud</strong> source in the project's <strong>Settings → Connections</strong>.</li><li>Name it. Enter a narrow JQL query, such as <code>project = ARG ORDER BY key ASC</code>. Replace ARG with the Jira project key, which can differ from the Pencils key.</li><li>If you do not know the Cloud ID, leave it blank for the first save. Choose <strong>Connect</strong>. Then sign in to Atlassian.</li><li>Open Connections again and choose <strong>Show Jira sites</strong>. Copy the ID of the correct site. Then choose <strong>Configure</strong> for the source. Paste the ID into Jira Cloud ID. This is a site ID, not the project key.</li><li>Map Jira status, type and priority labels. Choose <strong>Preview mapping</strong>. Then choose <strong>Sync now</strong>.</li><li>If you want, choose <strong>Turn on auto sync</strong>.</li></ol><p>The OAuth connection has the permissions of your account. A narrow JQL query limits this import, but not the OAuth grant.</p>",
      },
      {
        id: "publish",
        title: "Optional publication and permissions",
        html: '<p>In Configure, turn on only the write capabilities that you use. Add <code>write:jira-work</code> to the registered app. Then choose <strong>Reconnect</strong> to consent. Open an imported card and choose <strong>Publish to source</strong>. Review the action. Then choose <strong>Publish change</strong>.</p><div class="help-table"><table><thead><tr><th>Capability</th><th>Necessary input and Jira access</th></tr></thead><tbody><tr><th>Edit</th><td>Title/summary; Edit Issues.</td></tr><tr><th>Create</th><td>Project key, issue type ID and title; Create Issues.</td></tr><tr><th>Assign</th><td>Jira account ID, not display name; Assign Issues and an assignable user.</td></tr><tr><th>Transition</th><td>Available transition ID, not destination status ID; Transition Issues and workflow conditions.</td></tr><tr><th>Comment</th><td>Comment text; Add Comments.</td></tr></tbody></table></div><p>If necessary, ask your Jira administrator for account, issue-type or transition IDs. Project permissions, issue security, validators and mandatory fields still apply. A basic create cannot fill other mandatory custom fields. Pencils does not publish local comments by itself. <a href="https://developer.atlassian.com/cloud/jira/platform/scopes-for-oauth-2-3LO-and-forge-apps/" target="_blank" rel="noopener noreferrer">Atlassian: Jira scopes ↗</a>.</p>',
      },
      {
        id: "limits",
        title: "Current limits",
        html: "<p>This adapter supports Jira Cloud, not Data Center. It imports up to 10,000 issues that match, with a plain copy of each description. It does not make Jira boards, sprints, custom-field editors, attachment libraries or comment history again. If the query no longer returns an issue, Pencils labels it “not returned”. This does not confirm a deletion. If the result of a publication is not sure, review the source before you try again.</p>",
      },
    ],
  },
  {
    id: "excel",
    title: "SharePoint Excel",
    group: "Project integrations",
    summary:
      "Read rows from a named SharePoint .xlsx table. Changes to the workbook are made in Excel.",
    sections: [
      {
        id: "workbook",
        title: "Prepare the workbook",
        html: "<ol><li>Use an <code>.xlsx</code> file in a SharePoint document library that your work account can open.</li><li>Format the card range as an Excel <strong>Table</strong> with headers. Give it a name, for example <code>ProjectTasks</code>. A worksheet name or loose cell range is not enough.</li><li>Add a unique, stable text column, such as <code>TaskID</code>, with literal values like <code>ARG-EXT-001</code>. Do not use row numbers that can change, or formulas, for IDs.</li><li>Add a title and optional card columns. Write due dates as <code>YYYY-MM-DD</code> text. Pencils does not convert Excel date numbers.</li><li>Save the workbook to SharePoint.</li></ol><p>Example columns: <code>TaskID | Title | Status | Priority | Assignee | Due</code>. Map the exact names to Pencils fields, with the same capital letters.</p>",
      },
      {
        id: "microsoft",
        title: "Register the Microsoft connection",
        html: '<p>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. In Microsoft Entra ID → App registrations, register an app for your organisation. Add a <strong>Web</strong> redirect URI: <code>APP_ORIGIN/api/source-callback/excel</code>. <a href="https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app" target="_blank" rel="noopener noreferrer">Register an application ↗</a> · <a href="https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri" target="_blank" rel="noopener noreferrer">Configure the redirect URI ↗</a>.</p><p>Add delegated Microsoft Graph <code>Files.Read.All</code> and <code>offline_access</code>. Create a client secret and copy its <strong>value</strong>, not its ID. Set <code>MS_CLIENT_ID</code>, <code>MS_CLIENT_SECRET</code> and <code>MS_TENANT</code> (your directory tenant ID), then restart Pencils. <a href="https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials" target="_blank" rel="noopener noreferrer">Manage app credentials ↗</a>.</p><p>Your account must have access to the workbook. The tenant policy can make administrator consent necessary. Files.Read.All gives access to more than one workbook. The workbook that you select limits the import, not the OAuth grant. Pencils does not support permissions for selected resources only. <a href="https://learn.microsoft.com/en-us/graph/permissions-reference#filesreadall" target="_blank" rel="noopener noreferrer">Microsoft Graph permissions ↗</a>.</p>',
      },
      {
        id: "identifiers",
        title: "Find drive and workbook IDs",
        html: '<p>You must type the IDs into Pencils. Ask your SharePoint administrator for the Graph drive ID of the document library and the workbook item ID. As an alternative, use Graph Explorer with your work account. These are read-only lookup requests:</p><pre><code>GET https://graph.microsoft.com/v1.0/sites/contoso.sharepoint.com:/sites/Argus\nGET https://graph.microsoft.com/v1.0/sites/{site-id}/drives\nGET https://graph.microsoft.com/v1.0/drives/{drive-id}/root:/Plans/Project.xlsx</code></pre><p>Copy the site ID from the first result. From the second, select the library and copy its drive ID. Copy the workbook ID from the third. File paths start at the library root. In a URL, write special characters as URL codes. Do not paste share URLs into the ID fields.</p><p>Graph Explorer has separate consent. There, the site-by-path lookup must have <code>Sites.Read.All</code>. Pencils does not ask for it. If that lookup is blocked, ask an administrator for the IDs. <a href="https://learn.microsoft.com/en-us/graph/api/site-getbypath?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">Find a site ↗</a> · <a href="https://learn.microsoft.com/en-us/graph/api/drive-list?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">List libraries ↗</a> · <a href="https://learn.microsoft.com/en-us/graph/api/driveitem-get?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">Find a workbook ↗</a>.</p>',
      },
      {
        id: "sync",
        title: "Connect and sync",
        html: '<ol><li>Choose <strong>Settings → Connections → Add a source → SharePoint Excel</strong>.</li><li>Enter the source name, SharePoint drive ID, Workbook item ID, Named table (for example <code>ProjectTasks</code>) and Stable ID column (for example <code>TaskID</code>).</li><li>In Field mappings, map title to <code>Title</code>, status to <code>Status</code>, and so on. Add value mappings where source labels are different from project identifiers.</li><li>Save. Then choose <strong>Connect</strong> and use the account that can open the workbook.</li><li>Choose <strong>Preview mapping</strong>. Then choose <strong>Sync now</strong>. If you want, choose <strong>Turn on auto sync</strong>.</li></ol><p>Pencils downloads the workbook and reads the named table locally, and does not open an Excel edit session. <a href="https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">Microsoft Graph: download file content ↗</a>.</p>',
      },
      {
        id: "limits",
        title: "Read-only permissions and limits",
        html: "<p><strong>Pencils never writes to Excel.</strong> Edit the source workbook, save, then sync. Local changes to assignee, status, priority and dates stay in Pencils. Pencils does not ask for write permission for Excel or SharePoint. It does not calculate formulas. A formula in a column that is not the ID gives only its last saved value. Pencils does not accept IDs from formulas.</p><p>Limits: 20 MB downloaded, 100 MB expanded, 5,000 ZIP entries and 10,000 table rows. The import stops if an ID is not there or is there two times. It also stops if the table has a new name or a date is not valid. Tasks does not show Excel formats, charts or macros.</p>",
      },
    ],
  },
  {
    id: "sync",
    title: "Sync & problems",
    group: "Reference",
    summary:
      "Learn the sync states and resolve conflicts. Keep your local notes separate from source records.",
    sections: [
      {
        id: "controls",
        title: "Daily sync controls",
        html: "<p>Open <strong>Settings → Connections</strong> for record counts, last success, errors, conflicts and publish logs.</p><ul><li><strong>Preview mapping:</strong> read and create no cards.</li><li><strong>Sync now:</strong> import current values.</li><li><strong>Turn on auto sync / Pause:</strong> start or stop a read every five minutes while Pencils can get to the server and the source.</li><li><strong>Disconnect:</strong> remove credentials and stop reads. Local copies stay.</li><li><strong>Keep local / Use source:</strong> resolve a field conflict. Keep local does not publish.</li><li><strong>Export sync diagnostics:</strong> download details to find a fault, without OAuth credentials.</li></ul>",
      },
      {
        id: "problems",
        title: "Common problems",
        html: '<div class="help-table"><table><thead><tr><th>Problem</th><th>What to check</th></tr></thead><tbody><tr><th>Setup blocked</th><td>Check for local automatic sign-in, or a signed-in administrator with account sign-in. Check the environment variables. Restart the server.</td></tr><tr><th>Redirect mismatch / expired sign-in</th><td>APP_ORIGIN must match the registered callback and browser origin. Start Connect again. The OAuth state stays only for a short time, and only in your session.</td></tr><tr><th>401 or 403</th><td>Connect again. Check consent and access to the site or workbook. Microsoft tenant policy can block consent.</td></tr><tr><th>No Obsidian records</th><td>Folder mount, relative path, read permission and stable IDs. Checklists must have block IDs.</td></tr><tr><th>No Jira records</th><td>Cloud ID, JQL and browse permissions. Run the same query in Jira.</td></tr><tr><th>Excel preview fails</th><td>Drive/item IDs, named table, row IDs that are unique and typed as text, and ISO date text.</td></tr><tr><th>Unexpected status/type/priority</th><td>The value mapping must use the exact label of the source and an identifier that the project has.</td></tr><tr><th>Not returned</th><td>A change of the query or of access can hide the record. This does not confirm deletion.</td></tr><tr><th>Rate limit</th><td>Wait for the retry delay. If necessary, make the import scope smaller.</td></tr><tr><th>Publish conflict / uncertain result</th><td>Check the source. Sync and review again. Do not repeat a create or a comment before you check.</td></tr></tbody></table></div>',
      },
      {
        id: "storage",
        title: "Access and recovery",
        html: "<p>Only the owner and workspace administrators can see a source project, also after a disconnect. Pencils does not copy the access rules of each provider for each record. Access to the disk, backups and devices is separate. If you lose access to a source, sync stops. The imported files stay.</p><p><strong>Settings → Backups &amp; accounts</strong> has local drafts, history, trash and vault backups. Keep a backup of the installation with its hidden folders and the encryption key. A local recovery does not undo a publication to Jira. Check the publish logs before you try again.</p>",
      },
    ],
  },
  {
    id: "shortcuts",
    title: "Shortcuts & local access",
    group: "Reference",
    summary:
      "Keyboard controls, access from your iPad and the structure of your workspace.",
    sections: [
      {
        id: "keyboard",
        title: "Keyboard shortcuts",
        html: '<div class="help-table"><table><thead><tr><th>Action</th><th>Shortcut</th></tr></thead><tbody><tr><td>New card (every view except Boards)</td><td><kbd>N</kbd></td></tr><tr><td>Sticky note tool (on a board, like Miro)</td><td><kbd>N</kbd></td></tr><tr><td>Find a card</td><td><kbd>/</kbd></td></tr><tr><td>Right-click or long-press a card to edit its fields, copy its ID, duplicate, archive or delete it. On a card with dates, Unschedule clears both dates and times.</td><td><kbd>Shift + F10</kbd> or the menu key</td></tr><tr><td>Search all projects</td><td><kbd>Ctrl / ⌘ + K</kbd></td></tr><tr><td>Move a Bookmark or Command in Search</td><td><kbd>Alt + ↑</kbd> / <kbd>Alt + ↓</kbd></td></tr><tr><td>Save an open editor</td><td><kbd>Ctrl / ⌘ + Enter</kbd></td></tr><tr><td>In text, add a checkbox or change its check mark</td><td><kbd>Ctrl / ⌘ + L</kbd></td></tr><tr><td>Pan the board</td><td><kbd>Space + drag</kbd></td></tr><tr><td>Zoom the board</td><td><kbd>Ctrl / ⌘ + wheel</kbd></td></tr><tr><td>Undo a board change</td><td><kbd>Ctrl / ⌘ + Z</kbd></td></tr><tr><td>Edit selected arrow text</td><td><kbd>Enter</kbd></td></tr><tr><td>Copy the format of the selected object</td><td><kbd>Ctrl / ⌘ + Alt + C</kbd></td></tr><tr><td>Paste the format onto the selection</td><td><kbd>Ctrl / ⌘ + Alt + V</kbd></td></tr></tbody></table></div><p>In text fields, keys type as usual. The Boards menus also show the tools and shortcuts for boards.</p>',
      },
      {
        id: "network",
        title: "Connect from your iPad",
        html: "<p>Keep the server on. On the same local network, open <code>http://SERVER-IP:3000</code> in Safari. Use the LAN address of the server computer for SERVER-IP. Let the port through its firewall. If accounts or cloud connections must have HTTPS, use your HTTPS address.</p><p>Boards combines cards, notes, images and drawing. Apple Pencil draws. Use fingers to pan, pinch, select and move objects. Set the gestures in drawing controls. To draw offline, you must use trusted HTTPS and prepare while you are online. A browser checkpoint is not the same as a server save.</p>",
      },
      {
        id: "workspace",
        title: "Organisations, files and recovery",
        html: '<p>Switch organisations and projects with the two dropdowns in the sidebar; the + beside each title makes a new one. Each organisation has projects. Use <strong>Settings → General</strong> to move a project. Organisations live in <code>Organisations/</code>, cards as Markdown under <code>Projects/</code>, and boards as native <code>.canvas</code> files. Each file has its title as its name, and a card has its ID before the title. See <a href="#help/obsidian" data-action="help-article" data-id="obsidian">Obsidian</a> to learn how to use the files directly.</p><p>In shared mode, each trusted device that can get to the server can edit the workspace. Password accounts give administrator, organisation editor and viewer access. <strong>Settings → Backups &amp; accounts</strong> holds browser drafts, history, trash and vault backups.</p><p>Deleted cards, documents and boards wait in <strong>Settings → Trash</strong> for 30 days. There, Restore gets them back. After 30 days, Pencils deletes them permanently. Earlier versions of cards, documents and boards stay for 90 days. Pencils keeps each version from the last day. For a week, it keeps the last version of each hour. After that, it keeps the last version of each day. <strong>Settings → Audit log</strong> lists who created, changed, deleted or restored each card, document and board in the last 365 days. If one person saves one item again within ten minutes, it shows as one change. <strong>Settings → Debug</strong> lists what did not work. It shows the failed requests and errors of this browser. Administrators also see the failed requests, errors and warnings of the server. Copy puts the list on the clipboard for a bug report.</p>',
      },
    ],
  },
  roadmapArticle,
];

export function helpArticle(id) {
  return helpArticles.find((article) => article.id === id) || helpArticles[0];
}
