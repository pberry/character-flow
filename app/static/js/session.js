// Editing one open chart: what's selected, and every change to the chart. Each
// command changes the chart and the selection together, then sends one update, or
// none when nothing changed. So a command can't forget to report an edit, and a
// click that changes nothing is never saved. Knows nothing of the page: questions
// to the player, drawing, and saving are up to the caller.
//
// A thing on the chart is named by a reference: { type, id }, where type is "box",
// "lane", "item", "section", "group", "edge" or "sidebar" (the tracker column).
// The selection is one of those, { type: "boxes", ids }, { type: "badge", owner,
// index }, or null.

import * as G from "./groups.js";
import * as M from "./model.js";
import * as T from "./sidebar.js";
import { addBadge, removeBadge, setBadgeColor, updateBadge } from "./badges.js";
import { SLOT_GAP_X, boxMaxRight, endOfLane, findSlot, laneAt, layoutChart } from "./layout.js";

const FIND = {
  box: M.getBox,
  lane: M.getLane,
  item: T.getItem,
  section: T.getSection,
  group: G.getGroup,
  edge: (chart, id) => chart.edges.find((e) => e.id === id) || null,
  sidebar: (chart) => chart.sidebar,
};
const OWNERS = ["box", "item", "lane"]; // What can carry badges.
export const MAX_UNDO = 100;
// Holding an arrow key nudges many times a second. Undo takes a run of nudges back at once.
const NUDGE_PAUSE_MS = 1000;

// `onUpdate({ edited, selected })` runs after a command: `edited` when the chart
// changed, `selected` when something was selected (even if it was already).
export function createSession(chart, { onUpdate = () => {}, now = () => performance.now() } = {}) {
  let selection = null;
  let picked = false; // Whether the running command has selected something.

  const find = (ref) => FIND[ref?.type]?.(chart, ref.id) ?? null;
  const ownerRef = (id) => OWNERS.map((type) => ({ type, id })).find(find) || null;
  const owner = (id) => find(ownerRef(id));

  function pick(next) {
    selection = next;
    picked = true;
  }

  // What's left of the selection once things on the chart may have gone.
  function remaining(sel) {
    if (!sel) return null;
    if (sel.type === "badge") return owner(sel.owner)?.badges?.[sel.index] ? sel : ownerRef(sel.owner);
    if (sel.type !== "boxes") return find(sel) ? sel : null;
    const ids = sel.ids.filter((id) => M.getBox(chart, id));
    if (ids.length === sel.ids.length) return sel;
    return ids.length > 1 ? { type: "boxes", ids } : ids.length ? { type: "box", id: ids[0] } : null;
  }

  // The chart as JSON, as it was before each edit, and before each edit that was undone.
  const undone = [];
  const done = [];
  let last = {}; // The last command: { name, at }.

  // Keeps what the chart was, so the edit just made can be undone.
  function remember(before, continues) {
    if (!continues) done.push(before);
    if (done.length > MAX_UNDO) done.shift();
    undone.length = 0;
  }

  // Swaps the chart for the latest one in `from`, and keeps this one in `to`. The chart
  // stays the same object, since saving and drawing hold on to it.
  function travel(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(chart));
    for (const key of Object.keys(chart)) delete chart[key];
    Object.assign(chart, JSON.parse(from.pop()));
    last = {};
    // The badge in this place may be another one now.
    selection = remaining(selection?.type === "badge" ? ownerRef(selection.owner) : selection);
    onUpdate({ edited: true, selected: true });
  }

  // Runs a command, and says what it did.
  function run(name, command) {
    const before = JSON.stringify(chart);
    picked = false;
    const result = command();
    const left = remaining(selection);
    if (left !== selection) pick(left);
    const update = { edited: JSON.stringify(chart) !== before, selected: picked };
    const at = now();
    if (update.edited) remember(before, name === "nudge" && last.name === "nudge" && at - last.at < NUDGE_PAUSE_MS);
    last = { name, at };
    if (update.edited || update.selected) onUpdate(update);
    return result;
  }

  // Turns methods into commands.
  const commands = (methods) => Object.fromEntries(
    Object.entries(methods).map(([name, method]) => [name, (...args) => run(name, () => method(...args))]));

  // The ids of the selected box or boxes.
  function boxIds() {
    if (selection?.type === "box") return [selection.id];
    return selection?.type === "boxes" ? selection.ids : [];
  }

  // Badges can push a box's tick circles into more rows: keep a line of text.
  function refitBadges(id) {
    const box = M.getBox(chart, id);
    if (box?.count) M.resizeBox(chart, id, box.w, box.h);
  }

  // Other badges move up when one goes, so the selection goes back to their owner.
  function badgeRemoved(id) {
    if (selection?.type === "badge" && selection.owner === id) pick(ownerRef(id));
  }

  // Where a new box goes: around the point `at`, or else right of the selected box,
  // at the end of the selected lane, or in the lane at height `viewY`. It wraps to a
  // new row in the lane when the page edge is reached.
  function placeFor(size, { at, viewY }) {
    const layout = layoutChart(chart);
    if (at) {
      const lane = laneAt(layout, at.y);
      return { lane, x: at.x - size.w / 2, y: at.y - size.h / 2 - lane.top };
    }
    const maxRight = boxMaxRight(chart);
    if (selection?.type === "box") {
      const box = layout.boxes.find((b) => b.id === selection.id);
      const lane = layout.lanes.find((l) => l.id === box.lane);
      const start = { x: box.x + box.w + SLOT_GAP_X, y: box.y - lane.top, ...size };
      return { lane, ...findSlot(M.boxesInLane(chart, lane.id), start, maxRight) };
    }
    const lane = selection?.type === "lane"
      ? layout.lanes.find((l) => l.id === selection.id)
      : laneAt(layout, viewY);
    return { lane, ...endOfLane(M.boxesInLane(chart, lane.id), size, maxRight) };
  }

  return {
    chart, // To read. Everything that changes it is a command below.
    get selection() { return selection; },

    // The thing a reference names, or null when it's gone.
    find,
    // The box, tracker item, or lane with this id, and its reference. These carry badges.
    owner,
    ownerRef,
    // The selected thing itself, e.g. the box. Null for several boxes.
    selected: () => (selection?.type === "badge" ? owner(selection.owner)?.badges[selection.index] ?? null : find(selection)),
    // The name or label of a lane, section, group, or arrow, or null when it's gone.
    nameOf(ref) {
      const target = find(ref);
      return target && ((ref.type === "lane" || ref.type === "section" ? target.name : target.label) || "");
    },

    // Takes back the last edit, or puts back the last one taken back. A new edit
    // means there's nothing left to put back.
    undo: () => travel(done, undone),
    redo: () => travel(undone, done),
    get canUndo() { return done.length > 0; },
    get canRedo() { return undone.length > 0; },

    ...commands({
      // ---- selection -----------------------------------------------------

      select: pick,

      // From a badge to what it's on; from anything else to nothing.
      selectOutward() {
        pick(selection?.type === "badge" ? ownerRef(selection.owner) : null);
      },

      // Adds a box to the selection or takes it out, or does that to the selected group.
      toggleBox(id) {
        if (selection?.type === "group") {
          G.toggleMember(chart, selection.id, id);
          return;
        }
        const before = boxIds();
        const ids = before.includes(id) ? before.filter((x) => x !== id) : [...before, id];
        pick(ids.length > 1 ? { type: "boxes", ids } : ids.length ? { type: "box", id: ids[0] } : null);
      },

      // ---- whatever is selected ------------------------------------------

      // A lane goes with its boxes, but the last lane stays. A group's boxes stay.
      deleteSelection() {
        const { type, id, ids, owner: ownerId, index } = selection || {};
        if (type === "badge") {
          removeBadge(owner(ownerId), index);
          badgeRemoved(ownerId);
          refitBadges(ownerId);
        } else if (type === "box") M.deleteBox(chart, id);
        else if (type === "boxes") ids.forEach((box) => M.deleteBox(chart, box));
        else if (type === "group") G.deleteGroup(chart, id);
        else if (type === "edge") M.deleteEdge(chart, id);
        else if (type === "item") T.deleteItem(chart, id);
        else if (type === "section") T.deleteSection(chart, id);
        else if (type === "sidebar") M.setSidebar(chart, false);
        else if (type === "lane") M.deleteLane(chart, id);
      },

      // A box, lane, tracker item, or badge. Null puts a badge's own color back.
      setColor(color) {
        const { type, id, owner: ownerId, index } = selection || {};
        if (type === "badge") setBadgeColor(owner(ownerId), index, color);
        else if (type === "item") T.updateItem(chart, id, { color });
        else if (type === "box") M.updateBox(chart, id, { color });
        else if (type === "lane") M.updateLane(chart, id, { color });
      },

      setShape(shape) {
        if (selection?.type === "box") M.setShape(chart, selection.id, shape);
      },

      // Moves a lane, section, or tracker item up (-1) or down (+1).
      moveSelection(delta) {
        const move = { lane: M.moveLane, section: T.moveSection, item: T.moveItem }[selection?.type];
        move?.(chart, selection.id, delta);
      },

      // Shifts the selected boxes. Returns whether there were any.
      nudge: (dx, dy) => M.nudgeBoxes(chart, boxIds(), dx, dy).length > 0,

      groupSelection() {
        const group = G.addGroup(chart, boxIds());
        if (group) pick({ type: "group", id: group.id });
      },

      setGroupStyle(style) {
        if (selection?.type === "group") G.updateGroup(chart, selection.id, { style });
      },

      // On the selected box, tracker item, or lane.
      addBadge(type, text) {
        if (OWNERS.includes(selection?.type) && addBadge(find(selection), type, text)) refitBadges(selection.id);
      },

      // ---- something in particular ---------------------------------------
      // These name what they change: a field can finish after the selection has moved on.

      // Lanes and sections keep their old name rather than have none.
      rename(ref, text) {
        const name = text.trim();
        if (ref.type === "group") G.updateGroup(chart, ref.id, { label: name });
        else if (ref.type === "edge") M.updateEdge(chart, ref.id, { label: name });
        else if (name && ref.type === "lane") M.updateLane(chart, ref.id, { name });
        else if (name && ref.type === "section") T.renameSection(chart, ref.id, name);
      },

      // A box's or tracker item's text.
      setText(id, text) {
        const target = owner(id);
        if (target) target.text = text;
      },

      // Tick circles on a box or tracker item. 0 removes them.
      setCount(id, count) {
        if (M.getBox(chart, id)) M.setBoxCount(chart, id, count);
        else T.updateItem(chart, id, { count });
      },

      // Empty text removes the badge. `badge` is the badge itself, since its place can change.
      setBadgeText(ownerId, badge, text) {
        const target = owner(ownerId);
        const index = target?.badges?.indexOf(badge) ?? -1;
        if (index < 0) return;
        if (!updateBadge(target, index, text)) badgeRemoved(ownerId);
        refitBadges(ownerId);
      },

      moveBox(id, laneId, x, y) {
        M.bringToFront(chart, id);
        M.moveBox(chart, id, laneId, x, y);
      },

      resizeBox(id, w, h) {
        M.resizeBox(chart, id, w, h);
      },

      bringToFront: (id) => M.bringToFront(chart, id),

      connect(from, to) {
        M.addEdge(chart, from, to);
      },

      setOrientation(orientation) {
        chart.orientation = orientation;
      },

      // ---- new things ----------------------------------------------------
      // Each is selected once it's there.

      // A box from a palette card; see placeFor. Without a color it takes its lane's.
      addCard(card, place) {
        const size = M.shapeSize(card.shape);
        const { lane, x, y } = placeFor(size, place);
        const box = M.addBox(chart, { lane: lane.id, x, y, ...size, shape: card.shape, text: card.text, color: card.color || lane.color });
        pick({ type: "box", id: box.id });
        return box;
      },

      addLane(afterId = null) {
        pick({ type: "lane", id: M.addLane(chart, afterId).id });
      },

      addTrackerColumn() {
        M.setSidebar(chart, true);
        pick({ type: "sidebar", id: "sidebar" });
      },

      addSection(afterId = null) {
        const section = T.addSection(chart, afterId);
        if (section) pick({ type: "section", id: section.id });
      },

      // After the selected item, or at the end of the selected section.
      addItem() {
        const item = T.addItem(chart, selection?.type === "item" ? { afterId: selection.id } : { sectionId: selection?.id });
        if (item) pick({ type: "item", id: item.id });
        return item;
      },
    }),
  };
}
