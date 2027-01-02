import { canTransition, transitionError } from './workflow-model.js';
import { hierarchyError } from './hierarchy-model.js';
import { sourceReadOnly } from './source-model.js';
import { fieldOn } from './card-fields.js';
import { priorityOptions } from './task-priority.js';
import { tagMove } from './task-group-order.js';
import { configOf } from './source-join.js';

// A List group represents a field value; changing groups never edits other fields. A tag group
// (F0.21-91) swaps the tag the card came from (`from`) for the group's.
export function groupedTaskPatch(all, tasks, id, field, value, from = '') {
  const card = tasks.find(task => task.id === id), config = configOf(all, card);
  if (!card) throw new Error('The card no longer exists.');
  if (field === 'project' && value !== card.project) throw new Error('A card stays in its project.');
  if (!['status', 'assignee', 'priority', 'type', 'tags', 'project'].includes(field) || typeof value !== 'string')
    throw new Error('The group value is not correct.');
  if (!fieldOn(config, field)) throw new Error('The field of this group is turned off.');
  if (field === 'tags') { const tags = tagMove(card, from, value); return tags ? { tags } : {}; }
  if (sourceReadOnly(card, field)) throw new Error('The connected source manages the card type.');
  if (field === 'status' && !canTransition(config, card.status, value)) throw new Error(transitionError(config, card.status, value));
  if (field === 'priority' && !priorityOptions.includes(value)) throw new Error('The priority group is not correct.');
  if (field === 'type') {
    if (!config.types.includes(value)) throw new Error('The card type group is not correct.');
    const updated = { ...card, type: value };
    const errors = [hierarchyError(config, updated, tasks.find(task => task.id === card.parent)),
      ...tasks.filter(task => task.parent === id).map(child => hierarchyError(config, child, updated))];
    const error = errors.find(Boolean);
    if (error) throw new Error(error);
  }
  return (card[field] || '') === value ? {} : { [field]: value };
}

// Manual order is a local task property, including on imported tasks. A card of another data source has no place here (`guest`,
// source-join.js): it comes after the project's own cards, with the others of its source, the oldest first.
const source = (task) => (task.guest ? `${task.project} ${task.created || ''}` : '');
export const compareTaskOrder = (a, b) =>
  source(a).localeCompare(source(b)) || (a.order || 0) - (b.order || 0) || a.id.localeCompare(b.id);

export function reorderTasks(tasks, visibleIds, id, target, after = false) {
  const own = new Set(tasks.filter(t => !t.guest).map(t => t.id));
  const visible = [...new Set(visibleIds)].filter(key => own.has(key));
  if (id === target || !visible.includes(id) || !visible.includes(target)) return [];
  const moved = visible.filter(key => key !== id);
  moved.splice(moved.indexOf(target) + Number(after), 0, id);
  if (moved.every((key, i) => key === visible[i])) return [];
  return orderTasks(tasks, moved, id);
}

// The longest run of `values` that already rises, as a set of its indexes.
function longestRising(values) {
  const tails = [], before = [];
  values.forEach((value, i) => {
    let low = 0, high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < value) low = middle + 1;
      else high = middle;
    }
    before[i] = low ? tails[low - 1] : -1;
    tails[low] = i;
  });
  const kept = new Set();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = before[i]) kept.add(i);
  return kept;
}

// The rank changes that put `ordered` in that order (F0.22-45), writing as few cards as it can
// (F0.23-72): the longest run of them already in order stays, and each other card takes a rank
// in the gap after the card it now follows. A move writes the moved card (`dragged`) alone.
// Filtered, archived and other branches' cards keep their ranks.
export function orderTasks(all, ordered, dragged = null) {
  const tasks = all.filter(t => !t.guest);
  const byId = new Map(tasks.map(t => [t.id, t]));
  const named = [...new Set(ordered)].filter(key => byId.has(key));
  const base = [...tasks].sort(compareTaskOrder);
  const place = new Map(base.map((t, i) => [t.id, i]));
  const places = named.map(key => place.get(key));
  const rises = list => list.every((value, i) => !i || list[i - 1] < value);
  if (rises(places)) return [];
  const others = named.map((_, i) => i).filter(i => named[i] !== dragged);
  const kept = rises(others.map(i => places[i])) ? new Set(others) : longestRising(places);
  const moving = new Set(named.filter((_, i) => !kept.has(i)));
  // Each moved card goes straight after the named card before it; the ones before the first
  // kept card go straight before it.
  const follows = new Map();
  const lead = [];
  let anchor = null;
  named.forEach((key, i) => {
    if (kept.has(i)) anchor = key;
    else if (anchor) follows.set(anchor, [...(follows.get(anchor) || []), byId.get(key)]);
    else lead.push(byId.get(key));
  });
  const first = named.find((_, i) => kept.has(i));
  const full = base.filter(t => !moving.has(t.id)).flatMap(t => [...(t.id === first ? lead : []), t, ...(follows.get(t.id) || [])]);
  const changes = [];
  for (let i = 0; i < full.length; i++) {
    if (!moving.has(full[i].id)) continue;
    let end = i;
    while (end < full.length && moving.has(full[end].id)) end++;
    const count = end - i;
    let low = i ? (full[i - 1].order || 0) : null;
    let high = end < full.length ? (full[end].order || 0) : null;
    if (low == null) low = (high ?? 0) - 1024 * (count + 1);
    if (high == null) high = low + 1024 * (count + 1);
    const step = (high - low) / (count + 1);
    // Old projects can have tied/missing ranks. Rebalance every card once when no numeric
    // space remains.
    if (!Number.isFinite(step) || step <= 1e-6 || low + step === low || high - step === high)
      return full.flatMap((t, at) => t.order === 1024 * (at + 1) ? [] : [{ id: t.id, order: 1024 * (at + 1) }]);
    for (let at = i; at < end; at++) changes.push({ id: full[at].id, order: low + step * (at - i + 1) });
    i = end;
  }
  return changes;
}
