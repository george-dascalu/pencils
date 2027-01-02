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
  ? `<span class="roadmap-model" title="Primary coding model${item.modelBasis ? ` · ${escapeHtml(item.modelBasis)}` : ''}">${escapeHtml(item.model)}</span><span class="roadmap-effort" title="Reasoning effort setting">${escapeHtml(item.effort || 'Not recorded')}</span>`
  : '<span title="Model and effort were not recorded">—</span>';
const roadmapTable = (items) =>
  items.length
    ? `<div class="help-table"><table class="roadmap-table"><thead><tr><th>ID</th><th>Request</th><th>Requested</th><th title="Recorded start; recovered history uses the first response">Started</th><th>Done</th><th title="Elapsed time from Started to Done, including planning, queueing and tests">Took</th><th>Model / effort</th><th>Release</th></tr></thead><tbody>${items
        .map((i) => `<tr data-roadmap="${escapeHtml(i.id)}"><td>${escapeHtml(i.id)}</td><td>${escapeHtml(i.title)}</td><td>${roadmapWhen(i, 'requested')}</td><td>${roadmapWhen(i, 'started')}</td><td>${roadmapWhen(i, 'done')}</td><td title="${took(i.started, i.done) ? 'Elapsed time, including planning, queueing and tests' : 'Start or finish time was not recorded'}">${escapeHtml(took(i.started, i.done) || '—')}</td><td>${roadmapModel(i)}</td><td>${escapeHtml(i.version || "")}</td></tr>`)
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
  footer: "Updated with each release",
};

export const helpArticles = [
  {
    id: "start",
    title: "Help & guides",
    group: "Start here",
    summary:
      "Set up your workspace, connect project data and find your way around Pencils.",
    sections: [
      {
        id: "connect",
        title: "Bring your project together",
        html: '<p>A project can show local cards alongside Obsidian notes, Jira Cloud issues and rows from a SharePoint Excel table. Imported cards retain their source identity and a link to the original.</p><div class="help-cards"><a href="#help/integrations" data-action="help-article" data-id="integrations"><strong>Connect a project</strong><span>Combine sources and understand sync.</span></a><a href="#help/obsidian" data-action="help-article" data-id="obsidian"><strong>Obsidian</strong><span>Open the same vault or import a separate folder.</span></a><a href="#help/jira" data-action="help-article" data-id="jira"><strong>Jira Cloud</strong><span>Choose issues with a project-scoped query.</span></a><a href="#help/excel" data-action="help-article" data-id="excel"><strong>SharePoint Excel</strong><span>Import rows from a named Excel table.</span></a><a href="#help/miro" data-action="help-article" data-id="miro"><strong>Import from Miro</strong><span>Copy a board into an editable Pencils canvas.</span></a></div>',
      },
      {
        id: "data-sources",
        title: "Data sources: several sources in one project",
        html: '<p>A project can show more than its own cards. A <strong>data source</strong> is another project, a calendar, a Jira query or a list of notes. Its cards and events show in List, Kanban, Calendar and the other views, beside the cards of the project.</p><ol><li>Add your calendars, Jira queries and note lists in <strong>Settings → Data sources</strong>. Each project of the organisation can then use them.</li><li>Choose the sources of a project in the step <strong>Data sources</strong> of a new project, or in <strong>Settings → Project sources</strong>. Another project shows its open cards or all its cards.</li><li>In a view, press <strong>Sources</strong> in the bar (on a phone, open View options), and turn each source on or off. Each view keeps its own choice. It is the same for each person who uses the project.</li></ol><p>The cards stay where they are. A change goes to the card\'s own project, with the statuses, the people and the fields of that project. Use <strong>Filters</strong>, <strong>Group by</strong> or Kanban swimlanes to see one source at a time. A new card goes to the open project, and its Project field can give it to another one. The manual order is only for the cards of the open project. The Overview counts only these cards too. A person sees only the cards of the projects that they can open.</p><p><strong>Calendars.</strong> Choose <strong>Add a calendar</strong> and paste its iCal link. In Google Calendar, this is the secret address in iCal format. In Outlook, publish the calendar and copy the ICS link. In iCloud, share the calendar as a public calendar. The events show only in the Calendar. They are read-only, and Pencils reads them again after 15 minutes. Keep the link private: a person who has it can read the calendar.</p><p><strong>Notes of Obsidian.</strong> Choose <strong>Add a note list</strong> and give a folder, a tag, or both. A card takes the title, status, due, start, priority, assignee and tags from the properties of its note. In Obsidian, a press on the card opens the note. On a server, an administrator adds the list, and the server needs <code>OBSIDIAN_ROOT</code>.</p><p><strong>Jira Cloud.</strong> Choose <strong>Add a Jira query</strong>. Give it the address of your Jira, the e-mail of your Atlassian account, an API token without scopes, and a query (JQL). Ask your company first if it has a rule about tokens. The issues show as cards in each view. Kanban puts them into To do, In progress and Done, and each card shows its own status of Jira. Press an issue to see its details and to open it in Jira.</p><p>The dates that you give an issue are your plan. They stay in Pencils, and Jira does not get them. Clear them to see the due date of Jira again. To change the status too, turn on <strong>Allow changes</strong> in the form of the Jira query. A new status then goes to Jira, under the name of the person who gave the token, and only this person can change it. If Jira has more than one next step, press the issue and choose one. In Obsidian, a note list has the same switch: a new status, priority or date goes to the properties of the note. To bring issues into a project with all their fields, <a href="#help/jira" data-action="help-article" data-id="jira">connect the project to Jira</a> instead.</p>',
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
        html: '<p>Find <a href="#help/sync" data-action="help-article" data-id="sync">sync troubleshooting</a>, <a href="#help/shortcuts" data-action="help-article" data-id="shortcuts">keyboard shortcuts and local access</a>, <a href="#help/tables" data-action="help-article" data-id="tables">Tables documents</a>, and <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a> in the sidebar. Search looks through all guide text. Browser Back and Forward return to previous articles and project views.</p><p>These guides describe the features shipped in Pencils. Provider documentation was checked on 17 October 2026. Live consent, account permissions and Microsoft tenant policies still need verification with your own accounts.</p>',
      },
    ],
  },
  {
    id: "tables", title: "Tables documents", group: "Documents",
    summary: "Use worksheets, formulas, formatting and CSV files within your Markdown vault.",
    sections: [
      { id: "create", title: "Create and edit a table", html: '<p>Choose <strong>New → Table</strong>. New worksheets start with 100 rows. A Table is a document with one or more worksheets; it is separate from Tasks → Table, which lists project cards. Tap a cell to select it, then tap again to edit on touch screens. On desktop, double-click or press F2. The formula bar edits the selected cell. Enter applies; Escape cancels.</p><p>Arrow keys move between cells, Shift selects a range, Tab moves across, and Ctrl/⌘ Z undoes. Copy and paste ranges from other spreadsheets. The + beside the worksheet tabs adds a sheet; Worksheet options renames or deletes it.</p><p>Like a document, a Table has three views in Document tools (or the tray of the Documents tab on touch screens): <strong>Live preview</strong> shows the values; <strong>Source</strong> shows what each cell holds, such as its formula; <strong>Reading</strong> shows the values with nothing that edits them. Ctrl/⌘ E switches Source on and off.</p>' },
      { id: 'inline', title: 'Tables inside Markdown documents', html: '<p>Choose <strong>Insert → Table</strong> in a Markdown document. Pick a blank table or a saved layout. Use the + on the right to add a column, and the + below to add a row. The horizontal-width icon toggles wrapping and sideways scrolling.</p><p>Row and column handles select every cell in that row or column. Drag a handle to reorder; on touch screens hold it first. Shift-click another handle to extend a selection, or use <strong>Table options → Select cells</strong> with coordinates such as A1:C3. The header is row 1 in these coordinates. Format the selection together, merge it, or delete rows and columns from Table options. Press Delete on a selected handle to remove that row or column. Merging keeps all selected text. Select a merged cell to unmerge it; Ctrl/⌘ Z restores changes.</p><p>The document toolbar adds checklists, quotes, code blocks and other rich content inside a cell. <strong>Table options → Save table layout</strong> keeps the headers, alignment and merges in a Markdown document under Templates/Tables. Body content is optional. Simple tables remain pipe tables; merges and block content use HTML table markup in the same Markdown file.</p>' },
      { id: "split", title: "Two documents together", html: '<p>On desktop or iPad, open Document tools → Split side by side (or Split top and bottom). Each pane has a file picker. Search filenames, folders or #tags, or filter to documents, Tables, open files or bookmarks. Choose a Markdown or Table document in either pane; switching one keeps the other editor and its Undo history. Each editor saves independently. Drag the divider to resize; with the divider focused, arrow keys resize and Home resets it. Swap documents exchanges them; Close split returns to one pane, and Close first pane keeps the second document open. Phones show one editor at a time.</p>' },
      { id: "formulas", title: "Values and formulas", html: `<p>Begin formulas with <code>=</code>, for example <code>=B2*C2</code>, <code>=SUM(D2:D20)</code>, <code>=AVERAGE(B2:B10)</code> or <code>=IF(B2&gt;100,"Over","OK")</code>. Reference another sheet with <code>=Rates!A1</code>, or <code>='Project budget'!B2</code> when its name has spaces. Relative references move when copied; <code>$B$2</code> stays fixed.</p><p>Numbers, TRUE/FALSE, ISO dates such as 2026-11-02, and text remain distinct values. A leading apostrophe keeps a value literal. Leading zeroes stay as text. Invalid formulas display spreadsheet errors. Formulas run locally using the bundled Univer engine; no cloud account is needed. <a href="/vendor/sheets/THIRD_PARTY_LICENSES.txt" target="_blank" rel="noopener">Spreadsheet engine licences</a>.</p>` },
      { id: "format", title: "Format, sort and filter", html: '<p>The toolbar sets font, size, bold, italic, underline and strikethrough. Select text while editing a cell to format only those words. Cell formatting contains number/currency/percentage/date formats, alignment, wrapping, colours and borders. Drag a row or column header to move it; on touch screens, hold it first. Shift-click another header to select a run of rows or columns, or use its Select rows/Select columns menu on touch screens. Format, move, hide or delete that selection together. Its dropdown also renames a single row or column. Custom names appear beside the row number or column letter, so A1 formula references remain available. Rows and columns also changes the finite worksheet size or shows hidden tracks. Drag a header edge to resize it. Freeze rows and columns keeps up to five of each visible while scrolling.</p><p>Sort worksheet sorts complete rows by a chosen column and can keep the first row as headings. Filter worksheet shows rows whose selected column contains your text; the first row stays visible. Clear filters removes filtering; hidden rows stay hidden. Clear filters before moving columns.</p><p>Select a cell range and use Merge or unmerge cells. A merge keeps the top-left value; Pencils asks before removing other values. Undo restores them. Merged cells can be unmerged with the same button. Unfreeze a boundary before merging across it.</p>' },
      { id: "csv", title: "Import and export CSV", html: '<p>Open <strong>Document tools → Import CSV</strong>, select a CSV/TSV file, check its delimiter and preview, then Import worksheet. It adds a worksheet and keeps existing sheets. Values beginning with = import as text unless you enable formula interpretation. Export CSV downloads the active worksheet. CSV does not carry formatting or multiple worksheets; Excel and Google Sheets can export CSV for import here.</p>' },
      { id: "vault", title: "Files, history and size", html: '<p>The document stays a Markdown file with a readable preview and a link to immutable JSON snapshots in its tables folder. The JSON holds worksheets, formulas and formatting; editing the Markdown preview does not edit cells. Keep these files together when moving or backing up a vault.</p><p>Page versions restores both the document and its spreadsheet snapshot. Trash retains the document for 30 days. Failed saves remain in the browser recovery queue. Simultaneous edits use document revision checks.</p><p>The first release targets worksheets of up to 1,000 rows. File guards allow up to 20 sheets, 10,000 rows and 200 columns per sheet, with at most 100,000 populated cells and 1.5 MB of data across the document. Those guards are not a performance guarantee.</p>' },
    ],
  },
  {
    id: 'embeds', title: 'Embed documents', group: 'Documents',
    summary: 'Show a document, section, worksheet or cell range inside another Markdown document.',
    sections: [
      { id: 'insert', title: 'Insert an embed', html: '<p>In a Markdown document, choose <strong>Insert → Embed document</strong>, or type <code>/Embed</code> and choose Embed document. Select the source and either the whole document or a heading. Nested headings include their subsections and stop before the next heading at the same level.</p><p>Embeds appear in Live preview and Reading. They are read-only: press the source name to open it for editing. Changes to the source refresh the embed. Missing sources or sections show a message; circular references stop without freezing the document.</p>' },
      { id: 'markdown', title: 'Markdown references', html: '<p>Embeds use <a href="https://help.obsidian.md/embeds" target="_blank" rel="noopener noreferrer">Obsidian-style references</a>. You can type a title or file path directly:</p><pre><code>![[Project brief]]\n![[Project brief#Goals]]\n![[Project brief#Goals#Next steps]]\n![[Project brief#^summary]]</code></pre><p>For a block reference, add <code>^summary</code> at the end of its paragraph. For a list or quote, put its block ID on a separate line after the block. The picker writes the name of the file. When you rename a document in Pencils, its embeds and links in the project get the new name. References stay in the Markdown file; no copy of the source is saved in the host.</p>' },
      { id: 'tables', title: 'Tables, worksheets and ranges', html: '<p>Choose a Table in the same picker, then all worksheets or a single worksheet. An optional A1 range, such as <code>B2:D12</code>, limits the preview. Whole-workbook embeds have worksheet tabs. Formulas, rich text, cell formatting and merged cells use the saved spreadsheet data; the preview scrolls inside its own area and renders only visible rows and columns.</p><p>Pencils Table references name the worksheet and optional range after <code>#</code>:</p><pre><code>![[Budget]]\n![[Budget#Costs]]\n![[Budget#Costs!B2:D12]]</code></pre><p>Press the source name to open that worksheet and select its cells. Keep the source Table’s Markdown and JSON data together when moving or backing up the vault.</p>' },
    ],
  },
  {
    id: "integrations",
    title: "Connect a project",
    group: "Project integrations",
    summary:
      "Combine Obsidian, Jira Cloud and SharePoint Excel in one project, using a separate connection for each source.",
    sections: [
      {
        id: "steps",
        title: "Add your first source",
        html: '<ol><li>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. Source connections work with automatic local administrator sign-in or an administrator signed in using required authentication.</li><li>Open the project, then <strong>Settings</strong> at the bottom of the sidebar.</li><li>Choose <strong>Connections → Add a source</strong>.</li><li>Choose the provider, name the source and enter its folder, Jira query or workbook details. Leave optional write capabilities off initially.</li><li>Save the source. For Jira and Excel, choose <strong>Connect</strong> and complete sign-in and consent.</li><li>Choose <strong>Preview mapping</strong>. Check the fields and values; preview creates no cards.</li><li>Choose <strong>Sync now</strong>. Open Tasks → List, Tree, Table or Kanban to see imported records alongside local cards. Add them to Boards using the card picker or a Project frame\'s <strong>Update plan</strong>.</li><li>Optionally choose <strong>Enable polling</strong> for reads every five minutes while the server is running.</li></ol>',
      },
      {
        id: "mixed",
        title: "Use several sources together",
        html: "<p>Repeat Add a source in the same project, for example “Argus notes”, “Argus Jira” and “Argus delivery workbook”. Each has its own scope, field mapping and sync controls. Same-title records from different sources stay separate; Pencils does not merge them automatically. Use related-record links when they represent the same work.</p><p>Assignee, status, priority and dates can be edited locally. Once changed, they stay in Pencils across future syncs; title and type still follow the source. Your description, comments, dependencies and related-record links also stay local. Optional publication is a separate, reviewed action; local annotations are not sent automatically.</p>",
      },
      {
        id: "mapping",
        title: "Map fields and values",
        html: '<p>Field mappings connect Pencils fields to source properties or Excel columns. Blank uses the same name. Imported fields are <code>title</code>, <code>type</code>, <code>status</code>, <code>priority</code>, <code>assignee</code> and <code>due</code>. Jira already supplies these normalised names; use value mappings for its labels.</p><p>For the default workflow, use this example and adjust it to your source\'s exact labels and your project\'s identifiers:</p><pre><code>{\n  "status": {\n    "To Do": "todo",\n    "In Progress": "in-progress",\n    "Done": "done"\n  },\n  "type": {\n    "Task": "task",\n    "Story": "story",\n    "Bug": "bug"\n  },\n  "priority": {\n    "Highest": "urgent",\n    "High": "high",\n    "Medium": "medium",\n    "Low": "low"\n  }\n}</code></pre><p>Unmapped choices can fall back to project defaults, so check the preview. Due dates must be <code>YYYY-MM-DD</code> text. Source hierarchies, custom-field editors, attachments and source comment threads are not recreated by these imports.</p>',
      },
      {
        id: "permissions",
        title: "What each connection can do",
        html: '<div class="help-table"><table><thead><tr><th>Source</th><th>Read</th><th>Optional publication</th></tr></thead><tbody><tr><th>Obsidian folder</th><td>Notes with stable IDs and opted-in checklist blocks.</td><td>Note title, assignee and status. Checklist title and completion only.</td></tr><tr><th>Jira Cloud</th><td>Issues matching JQL and accessible to your account.</td><td>Create, edit title, assign, transition or comment.</td></tr><tr><th>SharePoint Excel</th><td>Rows from a named .xlsx table.</td><td>Read-only. Edit the original workbook.</td></tr></tbody></table></div><p>The first source makes the project private to its source owner and workspace administrators. Imported files and backups also exist on disk, where filesystem permissions apply. Disconnect removes credentials but retains imported cards and local notes.</p>',
      },
    ],
  },
  {
    id: "miro",
    title: "Import from Miro",
    group: "Project integrations",
    updated: "21 October 2026",
    summary:
      "Copy a Miro board into an editable Pencils canvas. This is a one-time import; later changes stay separate.",
    sections: [
      {
        id: "steps",
        title: "Import a board",
        html: '<ol><li>Open your project and choose <strong>Boards</strong> in the top navigation.</li><li>Press the open <strong>Boards</strong> tab and choose <strong>New board → Import from Miro</strong> in the board list.</li><li>Choose <strong>Connect Miro</strong> and complete sign-in. If that button is unavailable, expand <strong>Use an access token</strong> and follow the token steps below.</li><li>Paste the <strong>Miro board link or ID</strong>, or choose <strong>Browse available boards</strong>. Select <strong>Load board</strong>.</li><li>Choose <strong>New board</strong> or <strong>Current canvas</strong>, then review the card and frame options. The preview shows the layout, object counts and conversion notes.</li><li>After changing any options, select <strong>Update preview</strong>. Read the conversion notes, then select <strong>Import</strong>.</li><li>Select <strong>Open imported canvas</strong> to close the report and work with the imported content.</li></ol><p>You need internet access, access to the source board in Miro, and permission to edit the Pencils project. The importer reads a board link directly; it does not accept Miro <code>.rtb</code> backup files. Pencils saves the result as a <code>.canvas</code> file in your vault.</p>',
      },
      {
        id: "token",
        title: "Connect with an access token",
        html: '<p>Use this option when Miro sign-in has not been configured on your Pencils server.</p><ol><li>In Miro, open <strong>Settings → Your apps</strong> and create or select an app. Miro requires a Developer team to create an app.</li><li>Enable the <code>boards:read</code> permission and save the app settings.</li><li>Choose <strong>Install app and get OAuth token</strong>, select a team with access to the source board, then choose <strong>Install &amp; authorize</strong>. Copy the access token.</li><li>Back in Pencils, expand <strong>Use an access token</strong>, paste it into <strong>Miro access token</strong>, and choose <strong>Connect with token</strong>.</li></ol><p>For the Miro setup screens, see the <a href="https://developers.miro.com/docs/rest-api-build-your-first-hello-world-app" target="_blank" rel="noopener noreferrer">official app and token guide ↗</a> and <a href="https://developers.miro.com/reference/scopes" target="_blank" rel="noopener noreferrer">permission scopes ↗</a>. Pencils needs only read access.</p><p>Pencils keeps the token in server memory for up to 30 minutes and clears its connection after import or <strong>Disconnect</strong>. This clears the Pencils session; it does not uninstall the app from Miro.</p>',
      },
      {
        id: "options",
        title: "Choose what to import",
        html: '<ul><li><strong>Destination:</strong> start a new canvas or add to the current canvas. Importing again into the same canvas adds new source objects and preserves earlier imports and local edits; it does not refresh them.</li><li><strong>Frames to import:</strong> keep Whole board selected, or clear it and select frames. Nested contents are included.</li><li><strong>Cards:</strong> keep them as draft cards on the board, or choose Create project cards to add local Markdown cards to the project.</li><li><strong>Card type and status:</strong> choose the defaults for imported cards. Priority starts at Medium; available descriptions and dates are copied.</li><li><strong>Match assignees:</strong> review the matches to the project’s people. Unmatched people remain unassigned.</li></ul><p>Loading and updating a preview creates no project content. Select <strong>Import</strong> to save the reviewed result. The source Miro board stays unchanged.</p>',
      },
      {
        id: "conversion",
        title: "What carries over",
        html: '<div class="help-table"><table><thead><tr><th>Miro content</th><th>Result in Pencils</th></tr></thead><tbody><tr><th>Sticky notes, text, supported shapes and frames</th><td>Editable objects with their positions and supported styling.</td></tr><tr><th>Cards and app cards</th><td>Draft cards or project cards. App integrations are not carried over.</td></tr><tr><th>Connectors</th><td>Visual arrows between imported objects. These do not create card dependencies.</td></tr><tr><th>Accessible images, GIFs and supported documents</th><td>Local attachments and board objects.</td></tr><tr><th>Embeds and unsupported items returned by Miro</th><td>Links or labelled placeholders at their original positions.</td></tr></tbody></table></div><p>Comments, native tables/grids and freehand strokes are not recreated. Miro may omit unsupported objects from its API entirely. Fonts, transparency, text wrapping and arrow routing can differ. Check the conversion notes before importing; use separate image or CSV exports for content the API cannot provide.</p>',
      },
      {
        id: "troubleshooting",
        title: "If the import needs attention",
        html: '<ul><li><strong>Cannot connect:</strong> use local automatic sign-in or sign in to a Pencils account with project write access. For Miro sign-in, allow its popup; if sign-in is not configured, use an access token.</li><li><strong>Board missing or access denied:</strong> check the Miro account, team and app permissions. Browse available boards lists only the first 50; paste a board link to load another accessible board.</li><li><strong>Connection or preview expired:</strong> reconnect and load the board again. Import sessions and previews last up to 30 minutes.</li><li><strong>Import disabled or destination changed:</strong> select <strong>Update preview</strong>. An empty result can mean the selected objects were already imported into that canvas.</li><li><strong>Rate limit:</strong> wait for the retry delay shown in the error, then try again.</li><li><strong>Board too large:</strong> each source read supports up to 9,500 objects and 19,000 connectors. Split a larger source into smaller Miro boards first; selecting frames happens after the source is loaded. Media is limited to 10 MB per file and 50 MB per preview. The destination canvas also needs enough remaining capacity.</li></ul>',
      },
      {
        id: "setup",
        title: "Enable Connect Miro on your server",
        html: '<p>For administrators: create a Miro OAuth app with <code>boards:read</code> and register the exact callback <code>APP_ORIGIN/api/miro-callback</code>. Set <code>MIRO_CLIENT_ID</code>, <code>MIRO_CLIENT_SECRET</code> and <code>APP_ORIGIN</code> in the private server environment, then recreate or restart the service. The callback must use HTTPS or localhost. Open Pencils at that same origin before connecting.</p><p>The access-token option works without these OAuth settings. See <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a> for deployment and account settings, and <a href="https://developers.miro.com/docs/getting-started-with-oauth" target="_blank" rel="noopener noreferrer">Miro’s OAuth guide ↗</a> for app configuration.</p>',
      },
    ],
  },
  {
    id: "setup",
    title: "Server setup",
    group: "Project integrations",
    summary:
      "Prepare accounts, a reachable callback address and server-side configuration before connecting sources.",
    sections: [
      {
        id: "accounts",
        title: "Choose local sign-in or accounts",
        html: "<p>For a single-user installation on your computer or trusted local network, set <code>AUTH_MODE=local</code> and <code>LOCAL_USER_NAME=George</code> in your private <code>.env</code>, then run <code>docker compose up -d --no-build --force-recreate pencils</code>. Local and private-network connections automatically open as George with administrator access, including integrations. Settings shows the current identity. This mode trusts local network access; use required authentication behind a public reverse proxy.</p><p>For a personal installation with no login screen on any connection, including Tailscale, set <code>AUTH_MODE=single-user</code> and keep <code>LOCAL_USER_NAME=George</code>, then recreate the service. Integrations continue to work. Anyone who can reach the server gets full workspace access. Existing password accounts are kept if you later switch to required authentication.</p><p>For password-based accounts, create an administrator on the server before enabling required authentication. In a Bash terminal in the installation folder, Docker users can run:</p><pre><code>read -rs -p 'Admin password (12+ characters): ' PENCILS_ADMIN_PASSWORD\nprintf '\\n'\nprintf '%s' \"$PENCILS_ADMIN_PASSWORD\" | docker compose exec -T pencils node server/account.js admin\nunset PENCILS_ADMIN_PASSWORD</code></pre><p>Set <code>AUTH_MODE=required</code> in your private deployment environment, restart with <code>docker compose up -d</code>, and sign in as <code>admin</code>. For native Node, pipe the password to <code>node server/account.js admin</code> with the existing <code>VAULT_PATH</code>. Authentication changes affect every device using the installation.</p>",
      },
      {
        id: "address",
        title: "Choose a callback address",
        html: "<p>Set <code>APP_ORIGIN</code> to the address you actually open, including its port if needed. Cloud connections require HTTPS with a device-trusted certificate, or localhost for development. Plain LAN HTTP works for local workspace use but is rejected for cloud callbacks. Register these exact URLs, replacing the example origin:</p><pre><code>https://pencils.example.test/api/source-callback/jira\nhttps://pencils.example.test/api/source-callback/excel</code></pre><p>Open Pencils at that same origin before Connect. A localhost callback points to the device completing sign-in, so it is unsuitable for iPad sign-in to a server on another computer.</p>",
      },
      {
        id: "environment",
        title: "Configure only the providers you use",
        html: '<pre><code>AUTH_MODE=required\nAPP_ORIGIN=https://pencils.example.test\nCOOKIE_SECURE=true\n\nJIRA_CLIENT_ID=your-client-id\nJIRA_CLIENT_SECRET=your-client-secret\n\nMS_CLIENT_ID=your-application-client-id\nMS_CLIENT_SECRET=your-client-secret-value\nMS_TENANT=your-directory-tenant-id</code></pre><p>Keep actual secrets in the server\'s private environment or an untracked deployment file, never in cards or source mappings. Docker Compose passes these variables to the app; recreate the service after changes. Native Node users must export them to the server process and restart it.</p><p>For a separate Obsidian vault, follow the <a href="#help/obsidian" data-action="help-article" data-id="obsidian">folder mount instructions</a>. Stored OAuth tokens are encrypted using <code>.pencils/source-key</code>. Preserve that key with a full installation backup; a normal vault export is not a replacement.</p>',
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
        html: '<ol><li>Find the host folder configured as <code>VAULT_PATH</code>, normally the installation\'s <code>vault</code> folder. Docker\'s <code>/data</code> is its container path.</li><li>In Obsidian\'s vault switcher choose <strong>Open folder as vault</strong> and select that host folder.</li><li>Search for a card, a document or a board by its title: the title is the name of its file. The file of a card has the ID of the card first, for example <code>Projects/Garden/tasks/GARD-12 Dig the beds.md</code>. The name follows when you change the title in Pencils.</li><li>Edit Markdown or valid YAML properties, preserving IDs and project references. You can give a file or a folder another name: Pencils finds it by its ID, and then leaves its name alone. Do not copy the file of a card or a document: two files with one ID give an error until you remove one. External changes appear when Pencils can safely refresh.</li></ol><p>No data-source connection or OAuth is needed for shared files. Do not also import these card files into the same project as an Obsidian source: that creates duplicates. Another device needs its own access to the files through your chosen file-sync arrangement; the Pencils website does not transfer a vault into Obsidian.</p><p><a href="https://help.obsidian.md/manage-vaults" target="_blank" rel="noopener noreferrer">Obsidian: manage vaults ↗</a></p>',
      },
      {
        id: "both",
        title: "Option 2: one project in the plugin and in the app",
        html: '<p>With the Pencils plugin in Obsidian, the app can open the same projects from the same files. Obsidian and the app must run on one computer.</p><ol><li>Update the plugin to the version of the app, and start Obsidian one time.</li><li>In <code>.env</code>, set <code>OBSIDIAN_VAULT</code> to the path of the vault, and <code>OBSIDIAN_FOLDER</code> to the folder of Pencils in it, for example <code>Pencils</code>.</li><li>Run <code>docker compose up -d</code>.</li></ol><p>The app then shows these projects with its own projects. A change on one side shows on the other side in approximately one second. The app sees only this folder, and nothing else of the vault.</p><p>If the folder is not there, the app says so and your other projects still work. If the disk of the vault comes after the start of Docker, restart the app. With an older plugin, the app shows the projects but does not change them.</p>',
      },
      {
        id: "folder",
        title: "Option 3: import a separate notes folder",
        html: '<p>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. For native Node set <code>OBSIDIAN_ROOT=/absolute/path/to/your/vault</code>. For Docker add a read-only bind mount in <code>compose.override.yaml</code>:</p><pre><code>services:\n  pencils:\n    volumes:\n      - "/absolute/path/to/your/vault:/obsidian:ro"</code></pre><p>Set <code>OBSIDIAN_CONTAINER_ROOT=/obsidian</code> in the deployment environment, then run <code>docker compose up -d</code>. Keep the existing Pencils data mount. The process needs read permission on the selected folder.</p><p>In <strong>Settings → Connections → Add a source</strong>, select <strong>Obsidian folder</strong>. Set Folder to a path relative to the root, such as <code>Projects/Argus</code>; Stable note ID property to <code>id</code>; and Obsidian vault name to the name used on your device.</p>',
      },
      {
        id: "notes",
        title: "Prepare notes and checklists",
        html: '<p>Each imported note needs a non-empty, stable ID, unique within the selected folder. Keep it unchanged when renaming or moving the note within that folder. Add these properties at the top:</p><pre><code>---\nid: argus-requirements-001\ntitle: Review the requirements\ntype: task\nstatus: todo\npriority: medium\nassignee: George\ndue: "2026-10-30"\n---\nNotes and context stay here.\n\n- [ ] Review the API contract ^review-api</code></pre><p>To import that checklist item as an additional card, enable <strong>Include opted-in checklists</strong>. The note needs its ID, and each item needs a stable <code>^block-id</code>. Ordinary checkboxes without block IDs are skipped; the note itself is also imported.</p><p>Save, choose <strong>Preview mapping</strong>, then <strong>Sync now</strong>. Map different property names in Field mappings. <a href="https://help.obsidian.md/properties" target="_blank" rel="noopener noreferrer">Obsidian: properties ↗</a>.</p>',
      },
      {
        id: "writes",
        title: "Permissions and limits",
        html: '<p>Read-only filesystem access is enough for imports. Optional Edit, Assign and Transition publish a note\'s title, assignee or status and require an intentionally writable mount. Checklist blocks support title and todo/done changes only. Note creation and comment publication are unavailable.</p><p>Writes preserve note bodies and unrelated YAML, check the imported revision and retain a previous-file backup. Sync after external edits before publishing. Limits: 10,000 Markdown files, 50 MB total, 2 MB per file. Hidden files and symlinks are skipped; Obsidian plugins are not executed.</p><p><strong>Open in source</strong> uses an Obsidian URI, so Obsidian and the named vault must be available on the device opening it. <a href="https://help.obsidian.md/uri" target="_blank" rel="noopener noreferrer">Obsidian: URI links ↗</a>.</p>',
      },
    ],
  },
  {
    id: "jira",
    title: "Jira Cloud",
    group: "Project integrations",
    summary:
      "Import a scoped set of Jira issues and optionally publish specific changes after review.",
    sections: [
      {
        id: "oauth",
        title: "Prepare the OAuth app",
        html: '<p>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. For your own deployment, configure an OAuth 2.0 (3LO) integration in the <a href="https://developer.atlassian.com/console/myapps/" target="_blank" rel="noopener noreferrer">Atlassian developer console ↗</a>. Under Authorization enable OAuth 2.0 and register your exact <code>APP_ORIGIN/api/source-callback/jira</code> callback.</p><p>Under Permissions add Jira platform scopes <code>read:jira-work</code> and <code>read:jira-user</code>. Pencils also requests <code>offline_access</code> for refresh tokens. Set <code>JIRA_CLIENT_ID</code> and <code>JIRA_CLIENT_SECRET</code> on the server, then restart it.</p><p><a href="https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/" target="_blank" rel="noopener noreferrer">Atlassian: OAuth setup and distribution guidance ↗</a>. A distributed integration should use one developer-managed OAuth app; Atlassian\'s guidance excludes asking each customer for their own app or API token.</p>',
      },
      {
        id: "connect",
        title: "Connect the site and choose issues",
        html: "<ol><li>Add a <strong>Jira Cloud</strong> source in the project's <strong>Settings → Connections</strong>.</li><li>Name it and enter a narrow JQL query, such as <code>project = ARG ORDER BY key ASC</code>. Replace ARG with the Jira project key, which can differ from the Pencils key.</li><li>If you do not know the Cloud ID, leave it blank for the first save. Choose <strong>Connect</strong> and sign into Atlassian.</li><li>Open Connections again and choose <strong>Show Jira sites</strong>. Copy the intended site's ID, then <strong>Configure</strong> the source and paste it into Jira Cloud ID. This is a site ID, not the project key.</li><li>Map Jira status, type and priority labels. Choose <strong>Preview mapping</strong>, then <strong>Sync now</strong>.</li><li>Enable polling if wanted.</li></ol><p>The OAuth connection acts with your account's permissions. Narrow JQL limits this import but does not narrow the OAuth grant itself.</p>",
      },
      {
        id: "publish",
        title: "Optional publication and permissions",
        html: '<p>Enable only the write capabilities you need in Configure. Add <code>write:jira-work</code> to the registered app, then <strong>Reconnect</strong> to consent. Open an imported card, choose <strong>Publish to source</strong>, review the action, then <strong>Publish change</strong>.</p><div class="help-table"><table><thead><tr><th>Capability</th><th>Required input and Jira access</th></tr></thead><tbody><tr><th>Edit</th><td>Title/summary; Edit Issues.</td></tr><tr><th>Create</th><td>Project key, issue type ID and title; Create Issues.</td></tr><tr><th>Assign</th><td>Jira account ID, not display name; Assign Issues and an assignable user.</td></tr><tr><th>Transition</th><td>Available transition ID, not destination status ID; Transition Issues and workflow conditions.</td></tr><tr><th>Comment</th><td>Comment text; Add Comments.</td></tr></tbody></table></div><p>Ask your Jira administrator for account, issue-type or transition IDs if needed. Project permissions, issue security, validators and required fields still apply. Basic creation cannot supply additional required custom fields. Local Pencils comments do not publish automatically. <a href="https://developer.atlassian.com/cloud/jira/platform/scopes-for-oauth-2-3LO-and-forge-apps/" target="_blank" rel="noopener noreferrer">Atlassian: Jira scopes ↗</a>.</p>',
      },
      {
        id: "limits",
        title: "Current limits",
        html: "<p>This adapter supports Jira Cloud, not Data Center. Up to 10,000 matching issues and a normalised description snapshot are imported. Jira boards, sprints, custom-field editors, attachment libraries and comment history are not recreated. Missing query results are labelled not returned, not confirmed deleted. Review the source after an uncertain publication before retrying.</p>",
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
        html: "<ol><li>Use an <code>.xlsx</code> file in a SharePoint document library your work account can access.</li><li>Format the card range as an Excel <strong>Table</strong> with headers. Name it, for example <code>ProjectTasks</code>. A worksheet name or loose cell range is not enough.</li><li>Add a unique, stable text column, such as <code>TaskID</code>, with literal values like <code>ARG-EXT-001</code>. Do not use changing row numbers or formulas for IDs.</li><li>Add a title and optional card columns. Store due dates as <code>YYYY-MM-DD</code> text; numeric Excel date serials are not converted.</li><li>Save the workbook to SharePoint.</li></ol><p>Example columns: <code>TaskID | Title | Status | Priority | Assignee | Due</code>. Map the exact names, including case, to Pencils fields.</p>",
      },
      {
        id: "microsoft",
        title: "Register the Microsoft connection",
        html: '<p>Complete <a href="#help/setup" data-action="help-article" data-id="setup">server setup</a>. In Microsoft Entra ID → App registrations, register an app for your organisation. Add a <strong>Web</strong> redirect URI: <code>APP_ORIGIN/api/source-callback/excel</code>. <a href="https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app" target="_blank" rel="noopener noreferrer">Register an application ↗</a> · <a href="https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri" target="_blank" rel="noopener noreferrer">Configure the redirect URI ↗</a>.</p><p>Add delegated Microsoft Graph <code>Files.Read.All</code> and <code>offline_access</code>. Create a client secret and copy its <strong>value</strong>, not its ID. Set <code>MS_CLIENT_ID</code>, <code>MS_CLIENT_SECRET</code> and <code>MS_TENANT</code> (your directory tenant ID), then restart Pencils. <a href="https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials" target="_blank" rel="noopener noreferrer">Manage app credentials ↗</a>.</p><p>Your account needs workbook access; tenant policy may require administrator consent. Files.Read.All is broader than one workbook. Selecting a workbook limits the import, not the OAuth grant. Selected-resource permission variants are not implemented. <a href="https://learn.microsoft.com/en-us/graph/permissions-reference#filesreadall" target="_blank" rel="noopener noreferrer">Microsoft Graph permissions ↗</a>.</p>',
      },
      {
        id: "identifiers",
        title: "Find drive and workbook IDs",
        html: '<p>Pencils currently needs IDs entered manually. Ask your SharePoint administrator for the document library\'s Graph drive ID and workbook item ID, or use Graph Explorer with your work account. These are read-only lookup requests:</p><pre><code>GET https://graph.microsoft.com/v1.0/sites/contoso.sharepoint.com:/sites/Argus\nGET https://graph.microsoft.com/v1.0/sites/{site-id}/drives\nGET https://graph.microsoft.com/v1.0/drives/{drive-id}/root:/Plans/Project.xlsx</code></pre><p>Copy the site ID from the first result; select the library and copy its drive ID from the second; copy the workbook ID from the third. File paths are relative to the library root and special characters need URL encoding. Do not paste sharing URLs into the ID fields.</p><p>Graph Explorer has separate consent. The site-by-path lookup requires <code>Sites.Read.All</code> there; Pencils does not request it. Ask an administrator for the IDs if that lookup is blocked. <a href="https://learn.microsoft.com/en-us/graph/api/site-getbypath?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">Find a site ↗</a> · <a href="https://learn.microsoft.com/en-us/graph/api/drive-list?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">List libraries ↗</a> · <a href="https://learn.microsoft.com/en-us/graph/api/driveitem-get?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">Find a workbook ↗</a>.</p>',
      },
      {
        id: "sync",
        title: "Connect and sync",
        html: '<ol><li>Choose <strong>Settings → Connections → Add a source → SharePoint Excel</strong>.</li><li>Enter the source name, SharePoint drive ID, Workbook item ID, Named table (for example <code>ProjectTasks</code>) and Stable ID column (for example <code>TaskID</code>).</li><li>In Field mappings, map title to <code>Title</code>, status to <code>Status</code>, and so on. Add value mappings where source labels differ from project identifiers.</li><li>Save, then <strong>Connect</strong> using the account with workbook access.</li><li>Choose <strong>Preview mapping</strong>, then <strong>Sync now</strong>. Enable polling if wanted.</li></ol><p>Pencils downloads the workbook and reads the named table locally, without an Excel editing session. <a href="https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0" target="_blank" rel="noopener noreferrer">Microsoft Graph: download file content ↗</a>.</p>',
      },
      {
        id: "limits",
        title: "Read-only permissions and limits",
        html: "<p><strong>Pencils never writes to Excel.</strong> Edit the source workbook, save, then sync. Local changes to assignee, status, priority and dates stay in Pencils. No Excel or SharePoint write permission is requested. Formulas are not evaluated; non-ID formulas can expose only their cached saved values. Formula IDs are rejected.</p><p>Limits: 20 MB downloaded, 100 MB expanded, 5,000 ZIP entries and 10,000 table rows. Missing/duplicate IDs, a renamed table or invalid dates prevent import. Formatting, charts and macros are not reproduced in Tasks.</p>",
      },
    ],
  },
  {
    id: "sync",
    title: "Sync & troubleshooting",
    group: "Reference",
    summary:
      "Understand sync states, resolve conflicts and keep local annotations separate from source records.",
    sections: [
      {
        id: "controls",
        title: "Daily sync controls",
        html: "<p>Open <strong>Settings → Connections</strong> for record counts, last success, errors, conflicts and publish logs.</p><ul><li><strong>Preview mapping:</strong> read without creating cards.</li><li><strong>Sync now:</strong> import current values.</li><li><strong>Enable polling / Pause:</strong> start or stop five-minute reads while the server and source are reachable.</li><li><strong>Disconnect:</strong> remove credentials and stop reads; local copies remain.</li><li><strong>Keep local / Use source:</strong> resolve a field conflict. Keeping local does not publish.</li><li><strong>Export sync diagnostics:</strong> download troubleshooting details without OAuth credentials.</li></ul>",
      },
      {
        id: "problems",
        title: "Common problems",
        html: '<div class="help-table"><table><thead><tr><th>Problem</th><th>What to check</th></tr></thead><tbody><tr><th>Setup blocked</th><td>Local automatic sign-in or a signed-in administrator in required mode, environment variables and a restarted server.</td></tr><tr><th>Redirect mismatch / expired sign-in</th><td>APP_ORIGIN must match the registered callback and browser origin. Start Connect again; OAuth state is short-lived and tied to your session.</td></tr><tr><th>401 or 403</th><td>Reconnect; check consent and site/workbook access. Microsoft tenant policy can block consent.</td></tr><tr><th>No Obsidian records</th><td>Folder mount, relative path, read permission and stable IDs. Checklists require block IDs.</td></tr><tr><th>No Jira records</th><td>Cloud ID, JQL and browse permissions. Run the same query in Jira.</td></tr><tr><th>Excel preview fails</th><td>Drive/item IDs, named table, unique literal row IDs and ISO date text.</td></tr><tr><th>Unexpected status/type/priority</th><td>Value mapping uses the source\'s exact label and a configured project identifier.</td></tr><tr><th>Not returned</th><td>A query or access change may have hidden the record. This does not confirm deletion.</td></tr><tr><th>Rate limit</th><td>Wait for the retry delay; narrow the import scope if needed.</td></tr><tr><th>Publish conflict / uncertain result</th><td>Inspect the source, sync and review again. Do not blindly repeat creates or comments.</td></tr></tbody></table></div>',
      },
      {
        id: "storage",
        title: "Access and recovery",
        html: "<p>Source projects stay private to their owner and workspace administrators, including after disconnect. This personal integration model does not mirror each provider's record-level sharing. Disk, backup and device access are separate. Revoked source access stops future sync but does not erase imported files.</p><p><strong>Settings → Backups &amp; accounts</strong> contains local drafts, history, trash and vault backups. Keep an installation backup including hidden directories and the encryption key. Local recovery does not undo a remote Jira publication; inspect publish logs before retrying.</p>",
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
        html: '<div class="help-table"><table><thead><tr><th>Action</th><th>Shortcut</th></tr></thead><tbody><tr><td>New card (every view except Boards)</td><td><kbd>N</kbd></td></tr><tr><td>Sticky note tool (on a board, like Miro)</td><td><kbd>N</kbd></td></tr><tr><td>Find a card</td><td><kbd>/</kbd></td></tr><tr><td>Right-click or long-press a card to edit its fields, copy its ID, duplicate, archive or delete it. On a scheduled card, Unschedule clears both dates and times.</td><td><kbd>Shift + F10</kbd> or the menu key</td></tr><tr><td>Search all projects</td><td><kbd>Ctrl / ⌘ + K</kbd></td></tr><tr><td>Move a Bookmark or Command in Search</td><td><kbd>Alt + ↑</kbd> / <kbd>Alt + ↓</kbd></td></tr><tr><td>Save an open editor</td><td><kbd>Ctrl / ⌘ + Enter</kbd></td></tr><tr><td>Add a checkbox or toggle its completion while editing text</td><td><kbd>Ctrl / ⌘ + L</kbd></td></tr><tr><td>Pan the board</td><td><kbd>Space + drag</kbd></td></tr><tr><td>Zoom the board</td><td><kbd>Ctrl / ⌘ + wheel</kbd></td></tr><tr><td>Undo a board change</td><td><kbd>Ctrl / ⌘ + Z</kbd></td></tr><tr><td>Edit selected arrow text</td><td><kbd>Enter</kbd></td></tr><tr><td>Copy the selected object’s formatting</td><td><kbd>Ctrl / ⌘ + Alt + C</kbd></td></tr><tr><td>Paste formatting onto the selection</td><td><kbd>Ctrl / ⌘ + Alt + V</kbd></td></tr></tbody></table></div><p>Text inputs keep normal typing behaviour. Board-specific tools and shortcuts also appear in the Boards menus.</p>',
      },
      {
        id: "network",
        title: "Connect from your iPad",
        html: "<p>Keep the server running. On the same local network, open <code>http://SERVER-IP:3000</code> in Safari, replacing SERVER-IP with the server computer's LAN address. Allow the configured port through its firewall. Use your configured HTTPS address when accounts or cloud connections require it.</p><p>Boards combines cards, notes, images and drawing. Apple Pencil draws; fingers pan, pinch, select and manipulate objects. Configure gestures in drawing controls. Offline drawing requires trusted HTTPS and preparation while online. A browser checkpoint is not the same as a server save.</p>",
      },
      {
        id: "workspace",
        title: "Organisations, files and recovery",
        html: '<p>Switch organisations and projects with the two dropdowns in the sidebar; the + beside each title makes a new one. Each organisation has projects; use <strong>Settings → General</strong> to move a project. Organisations live in <code>Organisations/</code>, cards as Markdown under <code>Projects/</code>, and boards as native <code>.canvas</code> files. Each file has its title as its name, and a card has its ID before the title. See <a href="#help/obsidian" data-action="help-article" data-id="obsidian">Obsidian</a> for using the files directly.</p><p>Shared mode lets trusted devices reaching the server edit the workspace. Required accounts provide administrator, organisation editor and viewer access. <strong>Settings → Backups &amp; accounts</strong> holds browser drafts, history, trash and vault backups.</p><p>Deleted cards, documents and boards wait in <strong>Settings → Trash</strong> for 30 days, where Restore brings them back; then they are deleted for good. Earlier versions of cards, documents and boards stay for 90 days: every version from the last day, then the last of each hour for a week and the last of each day after that. <strong>Settings → Audit log</strong> lists who created, changed, deleted or restored each card, document and board over the last 365 days; one person’s saves of one item within ten minutes show as one change. <strong>Settings → Debug</strong> lists what failed: this browser’s failed requests and errors, and, for administrators, the server’s failed requests and its errors and warnings; Copy puts them on the clipboard for a bug report.</p>',
      },
    ],
  },
  roadmapArticle,
];

export function helpArticle(id) {
  return helpArticles.find((article) => article.id === id) || helpArticles[0];
}
