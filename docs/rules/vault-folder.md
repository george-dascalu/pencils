# One folder in Obsidian and in the app: rules

Part of the project rules. `AGENTS.md` has the rules that hold in every area; read it first.

- The app can open the folder of Pencils in an Obsidian vault beside its own vault (`server/vault-folder.js`). The plugin uses the same files at the same time, so the files are the only source.
- Both programs use `VaultStore` (`server/vault-store.js`, with `vault-boards.js`, `mend.js` and `strays.js`): the plugin on the files of Obsidian (`adapter: true`), the server on the disk. A rule for a file of the folder goes there, and never into one of the two programs.
- The server is never the home device. It gives a new card a number, but no name, no entry in the register, no own ID for the copy of a board and no repair. It writes no log for Sync (`renames.jsonl`, `versions/`). The plugin on the desktop does these.
- Each program has its own hidden folder (`store.hidden`: `.pencils` and `.pencils-server`) for its journal, new texts and copies. A program repairs only its own journal.
- Both take `.pencils/saving.lock` for each save (`server/saving-lock.js`). After a save of the other program, a save first reads the names and the cards again (`lookAgain`), because the watcher can be late. A phone does not take the lock: its changes come through Sync.
- `withFolder` sends each call to the store that has the project or the file. Give each new call of the store that the server uses a place in `RULES`; `test/vault-folder.test.js` finds a call without one. Give `mutate` the option `project` if the save changes only one project, so it does not wait for the other place.
- An organisation in both places is one (`joinOrganisation`). The app keeps what both notes had last (`organisations.json`), so a change on one side goes to the other one, also after a time without the folder. That memory counts only for the two notes with the same `created`, and it ends when the app puts a backup back: a new or an older note knows nothing of the people, and takes nobody out. Never let one note replace the other one: at the first start, the app has people that the note in Obsidian does not have.
- The app remembers which projects are in the folder (`projects.json`). Such a project never falls back to an old copy on the server, also when nobody can read it for a moment.
- A folder that gives no lock (a full disk, no permission) must not stop a save for the app's own projects. The guard in `vault-folder.js` stops a write in the folder without the lock.
- Code outside the store that uses the journal or the files of a project asks for its store first: `store.of(project)`.
- The disk of the folder can be away. Then show a message and the other projects, and never an empty project. Make no file and no folder there, also not in an empty folder in its place (`look` in `vault-folder.js`).
- A new form of the files gets a new `FORMAT` (`server/home-note.js`). The app only shows the projects of a folder with a newer form.
- After a change of the store, the lock or the names, run `SECONDS=60 node --test test/vault-folder-random.test.js`, and again with `SLEEP=1`. It starts the app and the plugin on one folder of invented cards, stops them at random, and finds what is lost.
- The app can ask for a file at the moment when the plugin gives it another name. A request that gets 404 looks at the names again and runs one more time (`missed`, in `server/http/application.ts`). Do not look at the names again inside a read: the look itself reads, and waits for itself.
