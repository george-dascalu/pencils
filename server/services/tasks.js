import { defaultPriority } from "../../public/task-priority.js";
import { localSourceFields, sourceReadOnly } from "../../public/source-model.js";
import { hierarchyError } from "../../public/hierarchy-model.js";
import { TRACKER, TRACKER_KEYS, changeLog, isTracker, readFields, trackerFault } from "../../public/tracker-model.js";
import {
  canTransition,
  hasStatus,
  initialStatus,
  isDone,
  transitionError,
} from "../../public/workflow-model.js";
import { membersForProject } from "../teams.js";
import {validateTaskBoards} from '../task-board-links.js';
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Problem } from "../problem.js";
import { trashName } from "../recovery.js";
import { schema, validateExtras, nextDate } from "../model.js";
import {
  PRIORITIES,
  idPattern,
  now,
  validId,
  title,
  body,
  choice,
  date,
  tags,
} from "../values.js";

export const tasksMethods = {
  validateTask(data, config = schema()) {
    validId(data.id);
    title(data.title);
    choice(data.type, config.types, "type");
    if (data.status && hasStatus(config, data.type)) choice(data.status, config.statuses, "status");
    validateExtras(data, config);
    choice(data.priority, PRIORITIES, "priority");
    date(data.due ?? null);
    tags(data.tags ?? []);
    if (
      data.related_records !== undefined &&
      (!Array.isArray(data.related_records) ||
        data.related_records.length > 200 ||
        data.related_records.some(
          (id) => typeof id !== "string" || !idPattern.test(id),
        ))
    )
      throw new Problem(400, "Related records must be up to 200 card IDs.");
    if (data.parent) validId(data.parent);
    if (data.milestone != null && typeof data.milestone !== "boolean")
      throw new Problem(400, "Milestone must be true or false.");
    if (
      data.assignee != null &&
      (typeof data.assignee !== "string" || data.assignee.length > 100)
    )
      throw new Problem(400, "Assignee must be text, up to 100 characters.");
  },
  // A card as the page gets it. Its file can keep a status from before its type had none, and it has none
  // if its type got its statuses while the card was in Trash, in an old version or in another program.
  shownTask(card, config) {
    if (!hasStatus(config, card.type)) return { ...card, status: "", ...(card.type === TRACKER && { log: card.log ?? [] }) };
    return card.status ? card : { ...card, status: initialStatus(config) };
  },
  async taskOf(project, card) {
    return this.shownTask(card, schema((await this.read(this.file(project, "project"))).data.schema));
  },
  async validateParent(project, taskId, parent) {
    if (!parent) return;
    validId(parent);
    const { items } = await this.children(project, "tasks", { shared: true });
    const map = new Map(items.map((t) => [t.id, t]));
    const seen = new Set([taskId]);
    let current = parent;
    while (current) {
      if (seen.has(current))
        throw new Problem(400, "A card cannot be its own ancestor.");
      if (!map.has(current))
        throw new Problem(
          400,
          "The parent card does not exist in this project.",
        );
      seen.add(current);
      current = map.get(current).parent;
    }
  },
  // A new card's parent, once its chain of ancestors is found to exist without a loop, read card by card
  // as validateParent does from the whole list.
  async newCardParent(project, taskId, parent, config) {
    validId(parent);
    const seen = new Set([taskId]);
    let current = parent, first;
    while (current) {
      if (seen.has(current)) throw new Problem(400, "A card cannot be its own ancestor.");
      const card = await this.listedTask(project, current, config);
      if (!card) throw new Problem(400, "The parent card does not exist in this project.");
      first ??= card;
      seen.add(current);
      current = card.parent;
    }
    return first;
  },
  async assignPerson(projectId, data, input, current = null) {
    const project = (await this.read(this.file(projectId, "project"))).data;
    const organisation = await this.getOrganisation(project.organisation);
    const people = membersForProject(project, organisation);
    const requestedId = input.assignee_id || null;
    if (
      current &&
      !current.assignee_id &&
      !requestedId &&
      input.assignee === current.assignee
    ) {
      data.assignee_id = null;
      return;
    }
    if (
      current &&
      !Object.hasOwn(input, "assignee_id") &&
      (!Object.hasOwn(input, "assignee") || input.assignee === current.assignee)
    )
      return;
    if (
      !data.assignee &&
      (!requestedId || requestedId === current?.assignee_id)
    ) {
      data.assignee_id = null;
      return;
    }
    const changedName =
      current &&
      Object.hasOwn(input, "assignee") &&
      input.assignee !== current.assignee &&
      requestedId === current.assignee_id;
    const person = people.find((p) =>
      requestedId && !changedName
        ? p.id === requestedId
        : p.name === data.assignee,
    );
    if (person) {
      data.assignee_id = person.id;
      data.assignee = person.name;
      return;
    }
    // Preserve an unchanged former member while editing unrelated task fields.
    const priorName =
      (organisation.people || []).find((p) => p.id === current?.assignee_id)
        ?.name || current?.assignee;
    if (
      current?.assignee_id &&
      requestedId === current.assignee_id &&
      (!Object.hasOwn(input, "assignee") ||
        [current.assignee, priorName].includes(input.assignee))
    ) {
      data.assignee = priorName;
      return;
    }
    // Free-text names only where the organisation has nobody set up yet.
    if (requestedId || (organisation.people || []).length || (organisation.teams || []).length)
      throw new Problem(400, "Choose an assignee from this project's people.");
    data.assignee_id = null;
  },
  async validateHierarchy(project, data, config, parentTask) {
    const { items } = await this.children(project, "tasks", { shared: true });
    const error = hierarchyError(
      config,
      data,
      parentTask || items.find((t) => t.id === data.parent),
    );
    if (error) throw new Problem(400, error);
    for (const child of items.filter((t) => t.parent === data.id)) {
      const error = hierarchyError(config, child, data);
      if (error) throw new Problem(400, error);
    }
  },
  async createTaskBundle(project, input, { assign } = {}) {
    if (!Array.isArray(input.subtasks) || input.subtasks.length > 100)
      throw new Problem(400, "Add up to 100 subtasks at a time.");
    const parent = await this.createTask(
      project,
      { ...input, subtasks: undefined },
      { prepare: true, assign },
    );
    const children = [];
    for (const child of input.subtasks) {
      if (!child || typeof child !== "object" || Array.isArray(child))
        throw new Problem(400, "The subtask is not correct.");
      children.push(
        await this.createTask(
          project,
          {
            title: child.title,
            type: child.type,
            body: child.body,
            parent: parent.data.id,
          },
          { prepare: true, parentTask: parent.data },
        ),
      );
    }
    const written = []; // after an error, the journal takes the written cards back
    for (const prepared of [parent, ...children]) {
      const data = prepared.data;
      Object.assign(data, await this.ensureTaskIdentities(project, data.id, { sweep: false }));
      if (data.key) data.aliases.unshift(data.key);
      written.push(
        this.shownTask(
          await this.write(
            this.file(project, "tasks", data.id),
            data,
            prepared.body,
          ),
          prepared.config,
        ),
      );
    }
    return written[0];
  },
  async createTask(project, input, internal = {}) {
    if (!internal.prepare && input.creation_request) {
      if (
        typeof input.creation_request !== "string" ||
        !/^[\w-]{1,100}$/.test(input.creation_request)
      )
        throw new Problem(400, "The creation request is not correct.");
      const existing = await this.requestedTask(project, "creation_request", input.creation_request);
      if (existing) return existing;
    }
    if (input.canvas_source) {
      if (
        typeof input.canvas_source !== "string" ||
        !/^canvas:[\w-]+:[\w-]+$/.test(input.canvas_source) ||
        input.canvas_source.length > 200
      )
        throw new Problem(400, "The canvas source is not correct.");
      const existing = await this.requestedTask(project, "canvas_source", input.canvas_source);
      if (existing) return existing;
    }
    if (!internal.prepare && input.subtasks !== undefined)
      return this.createTaskBundle(project, input, internal);
    const projectData = (await this.read(this.file(project, "project"))).data;
    let config = schema(projectData.schema);
    if (input.type === TRACKER && input.log && !config.types.includes(TRACKER)) config = await this.addTrackerType(project, config);
    // Cards people make in the app (internal.assign) start with the project's auto-assignee
    // (F0.22-25) when they name nobody, while that person is still in the project and the
    // Assignee field is on.
    if (internal.assign && config.default_assignee && !config.off?.includes("assignee") && input.assignee === undefined && input.assignee_id === undefined) {
      const person = membersForProject(projectData, await this.getOrganisation(projectData.organisation)).find((p) => p.id === config.default_assignee);
      if (person) input = { ...input, assignee: person.name, assignee_id: person.id };
    }
    const id = `t-${randomUUID().slice(0, 8)}`;
    const type = input.type ?? (config.types.includes("task") ? "task" : config.types[0]);
    const data = {
      id,
      kind: "task",
      ...(input.creation_request
        ? { creation_request: input.creation_request }
        : {}),
      ...(input.canvas_source ? { canvas_source: input.canvas_source } : {}),
      project,
      title: title(input.title),
      type,
      status: hasStatus(config, type) ? input.status || initialStatus(config) : undefined,
      priority: input.priority ?? defaultPriority,
      parent: input.parent || null,
      assignee: input.assignee ?? "",
      due: input.due || null,
      tags: input.tags ?? [],
      created: now(),
      updated: now(),
    };
    for (const key of [
      "start",
      "start_time",
      "due_time",
      "milestone",
      "estimate",
      "dependencies",
      "related_records",
      "documents",
      "boards",
      "notes",
      "recurrence",
      "fields",
      "comments",
      "order",
      "archived",
    ])
      if (key in input) data[key] = input[key];
    this.setTracker(data, input);
    data.aliases = [data.title];
    if (internal.recurrenceSource)
      data.recurrence_source = internal.recurrenceSource;
    await this.assignPerson(project, data, input);
    this.validateTask(data, config);
    await validateTaskBoards(this, project, data.boards);
    // A new card has no children yet, so its chain of parents is all these checks read (F0.22-51).
    const parentTask = internal.parentTask || (data.parent ? await this.newCardParent(project, id, data.parent, config) : undefined);
    const hierarchy = hierarchyError(config, data, parentTask);
    if (hierarchy) throw new Problem(400, hierarchy);
    await this.validateDependencies(project, id, data.dependencies);
    const taskBody = body(input.body ?? "");
    if (internal.prepare) return { data, body: taskBody, config };
    Object.assign(data, await this.ensureTaskIdentities(project, id, { sweep: false }));
    if (data.key) data.aliases.unshift(data.key);
    return this.shownTask(await this.write(this.file(project, "tasks", id), data, taskBody), config);
  },
  async updateTask(project, id, input) {
    const file = this.file(project, "tasks", id),
      current = await this.read(file);
    this.checkRevision(current, input.revision);
    if (current.data.source) {
      for (const key of [
        "title",
        "type",
        "status",
        "priority",
        "assignee",
        "due",
      ])
        if (
          key in input && sourceReadOnly(current.data, key) &&
          JSON.stringify(input[key] || null) !==
            JSON.stringify(current.data[key] || null)
        )
          throw new Problem(
            403,
            "This field belongs to a connected source. Use Publish to source, or change it in the source and then sync.",
          );
    }
    const data = { ...current.data, updated: now() };
    if (data.source) {
      const changed = localSourceFields.filter(key => key in input && (input[key] || null) !== (current.data[key] || null));
      if (changed.length) data.source = { ...data.source, local_fields: [...new Set([...(data.source.local_fields || []), ...changed])] };
    }
    for (const key of [
      "title",
      "type",
      "status",
      "priority",
      "parent",
      "assignee",
      "due",
      "tags",
      "start",
      "start_time",
      "due_time",
      "milestone",
      "estimate",
      "dependencies",
      "related_records",
      "documents",
      "boards",
      "notes",
      "recurrence",
      "fields",
      "comments",
      "order",
      "archived",
      "backlog",
    ])
      if (key in input) data[key] = input[key];
    this.setTracker(data, input, current.data);
    data.title = title(data.title);
    data.parent ||= null;
    data.due ||= null;
    const config = schema(
      (await this.read(this.file(project, "project"))).data.schema,
    );
    // A type without a status takes none: the file keeps the one from before.
    const before = this.shownTask(current.data, config);
    if (!hasStatus(config, data.type)) data.status = current.data.status;
    else if (!input.status) data.status = config.statuses.includes(current.data.status) ? current.data.status : initialStatus(config);
    if (before.status && hasStatus(config, data.type) && !canTransition(config, before.status, data.status))
      throw new Problem(
        400,
        transitionError(config, before.status, data.status),
      );
    await this.assignPerson(project, data, input, current.data);
    this.validateTask(data, config);
    await validateTaskBoards(this, project, data.boards, current.data.boards);
    // Notes, dates, status and assignee edits cannot change the task graph.
    // Avoid reading every sibling three times for these common saves.
    if (
      data.parent !== current.data.parent ||
      data.type !== current.data.type
    ) {
      await this.validateParent(project, id, data.parent);
      await this.validateHierarchy(project, data, config);
    }
    if (
      JSON.stringify(data.dependencies || []) !==
      JSON.stringify(current.data.dependencies || [])
    )
      await this.validateDependencies(project, id, data.dependencies);
    if (data.title !== current.data.title)
      data.aliases = [
        ...new Set([
          data.title,
          ...(Array.isArray(data.aliases) ? data.aliases : []),
        ]),
      ].slice(0, 20);
    const next = await this.nextRepeat(project, data, current.data, "body" in input ? input.body : current.body, config);
    if (next) data.recurrence_next = next;
    const saved = this.shownTask(await this.write(
      file,
      data,
      "body" in input ? body(input.body) : current.body,
      current,
    ), config);
    if (this.automations && before.status && saved.status && before.status !== saved.status) {
      await this.automations.onStatus(project, before, saved);
      return this.shownTask(this.public(await this.read(file), file), config);
    }
    return saved;
  },
  // Only a change of the settings is checked: a file can have a property of its own with one of these names.
  // The page sends a whole card, and the empty log that it shows for a card without one is no change (shownTask).
  setTracker(data, input, old = null) {
    const keys = TRACKER_KEYS.filter((key) => key in input && !(key === "log" && old && old.log == null && !input.log?.length) && JSON.stringify(input[key] ?? null) !== JSON.stringify(data[key] ?? null));
    for (const key of keys) data[key] = input[key] ?? undefined;
    const fault = keys.length && isTracker(data) && trackerFault(data);
    if (fault) throw new Problem(400, fault);
  },
  // The first tracker of a project adds its card type, whose cards have no status.
  async addTrackerType(project, config) {
    const { revision } = await this.read(this.file(project, "project")), { types, types_no_status = [], type_icons, hierarchy } = config;
    const saved = await this.updateProject(project, { revision, schema: {
      ...config, types: [...types, TRACKER], types_no_status: [...types_no_status, TRACKER], type_icons: { ...type_icons, [TRACKER]: "activity" },
      ...(hierarchy && { hierarchy: { ...hierarchy, roots: [...hierarchy.roots, TRACKER], children: { ...hierarchy.children, [TRACKER]: [] } } }),
    } });
    return schema(saved.schema);
  },
  // One entry of a tracker: a line comes, goes or changes in the text that the file has now, so an older page cannot overwrite the others.
  async logTask(project, id, change) {
    for (let tries = 1; ; tries++) {
      const current = await this.read(this.file(project, "tasks", id)), card = await this.taskOf(project, current.data);
      if (!isTracker(card)) throw new Problem(400, "This card is not a tracker.");
      let text;
      try { text = changeLog(current.body, change, readFields(card.log, card.show)); }
      catch (error) { throw new Problem(error.gone ? 409 : 400, error.message); }
      if (text === current.body) return this.taskOf(project, this.public(current, this.file(project, "tasks", id)));
      try { return await this.updateTask(project, id, { revision: current.revision, body: text }); }
      catch (error) { if (error.status !== 409 || tries === 3) throw error; } // another program saved the file at this moment
    }
  },
  // The entry of a line of text (`entry` of lineReader). Gives the tracker, or null if the line must become a card: the tracker
  // does not take it, for example because it is full, or the entry is there already and `again` does not say that it is the same one.
  async logLine(project, { to, starts, add }, again = false) {
    try {
      const card = starts ? await this.createTask(project, starts) : await this.listedTask(project, to.id);
      if (!card || card.archived || (starts && card.title !== starts.title)) return null; // a person changed the tracker of the new year
      const made = await this.logTask(project, card.id, { add });
      return again || made.body !== card.body ? made : null;
    } catch (error) {
      if (error instanceof Problem && error.status < 500) return null;
      throw error;
    }
  },
  // Completing a recurring task creates exactly one successor for this task ID; one without dates has
  // nothing to repeat from. Gives the successor's ID, or undefined when this change completes none.
  async nextRepeat(project, data, before, text, config) {
    if (
      !data.recurrence ||
      !(data.start || data.due) ||
      !hasStatus(config, data.type) ||
      !isDone(config, data) ||
      isDone(config, before) ||
      data.recurrence_next
    )
      return undefined;
    const { items } = await this.children(project, "tasks");
    let successor = items.find((t) => t.recurrence_source === data.id);
    if (!successor) {
      // The next card keeps the card's length in days: a month's end moves the start (31 January
      // to 28 February), and an end counted on its own could land before it.
      const start = data.start ? nextDate(data.start, data.recurrence) : null;
      const days = data.start && data.due ? Math.round((Date.parse(data.due) - Date.parse(data.start)) / 86_400_000) : null;
      const next = {
        ...data,
        status:
          config.initial_status ||
          config.statuses.find((s) => !config.done.includes(s)) ||
          config.statuses[0],
        due: days != null ? new Date(Date.parse(start) + days * 86_400_000).toISOString().slice(0, 10) : data.due ? nextDate(data.due, data.recurrence) : null,
        start,
        comments: [],
        body: text,
        // The card's own request would return the card itself.
        creation_request: undefined,
        canvas_source: undefined,
      };
      const make = (card) => this.createTask(project, card, { recurrenceSource: data.id });
      // A person who left the project, or a board or parent that is gone, stays on the card but
      // is refused on a new one: the next card goes without them, so the card can become done.
      successor = await make(next).catch((error) => {
        if (error?.status !== 400) throw error;
        return make({ ...next, assignee: "", assignee_id: null, boards: [], parent: null });
      });
    }
    return successor.id;
  },
  async deleteTask(project, id, revision) {
    const file = this.file(project, "tasks", id),
      current = await this.read(file);
    this.checkRevision(current, revision);
    const { items, warnings } = await this.children(project, "tasks");
    if (warnings.length)
      throw new Problem(
        409,
        "Repair the card files that Pencils cannot read before you remove cards.",
      );
    if (items.some((t) => t.parent === id))
      throw new Problem(400, "Move or remove the subtasks first.");
    const trash = path.join(this.root, ".trash", trashName(id, file));
    await this.safe(trash);
    await fs.mkdir(path.dirname(trash), { recursive: true });
    if (items.some((t) => (t.dependencies || []).includes(id)))
      throw new Problem(400, "Remove references to this dependency first.");
    await this.journal.move(file, trash);
    this.auditRecord(current, null, "deleted");
    this.changed(file);
    return { ok: true };
  },
};
