import { test } from "node:test";
import assert from "node:assert/strict";
import { addBox, newChart } from "../../app/static/js/model.js";
import { MAX_UNDO, createSession } from "../../app/static/js/session.js";

const EDIT = { edited: true, selected: false };
const SELECT = { edited: false, selected: true };
const BOTH = { edited: true, selected: true };
const box = (id) => ({ type: "box", id });

// A chart with boxes b1 to b3 side by side in the first lane.
function setup() {
  const chart = newChart();
  const lane = chart.lanes[0].id;
  for (const x of [20, 220, 420]) addBox(chart, { lane, x, y: 20 });
  const updates = [];
  let time = 0;
  const session = createSession(chart, { onUpdate: (u) => updates.push(u), now: () => time });
  return {
    chart, session, lane,
    wait(ms) { time += ms; },
    // The updates since last asked.
    updates: () => updates.splice(0),
    select(sel) { session.select(sel); updates.length = 0; },
  };
}

test("selecting is an update but not an edit", () => {
  const { session, updates } = setup();
  session.select(box("b1"));
  assert.deepEqual(updates(), [SELECT]);
  assert.equal(session.selected().id, "b1");
  session.selectOutward();
  assert.equal(session.selection, null);
  assert.equal(session.selected(), null);
});

test("a command sends one update, for the chart and the selection together", () => {
  const { session, updates, chart } = setup();
  const added = session.addCard({ text: "Rage", color: null }, { viewY: 10 });
  assert.deepEqual(updates(), [BOTH]);
  assert.deepEqual(session.selection, box(added.id));
  assert.equal(added.color, chart.lanes[0].color);
  session.setShape("diamond");
  assert.deepEqual(updates(), [EDIT]);
});

test("commands that change nothing aren't edits", () => {
  const { session, updates, select, chart, lane } = setup();
  const [from, to] = [{ box: "b1", side: "right" }, { box: "b2", side: "left" }];
  session.connect(from, to);
  assert.deepEqual(updates(), [EDIT]);
  session.connect(from, to);
  session.connect(from, { box: "b1", side: "left" });
  assert.equal(chart.edges.length, 1);

  select(box("b1"));
  session.setColor(chart.boxes[0].color);
  session.setShape(chart.boxes[0].shape);
  session.setCount("b1", 0);
  session.setText("b1", chart.boxes[0].text);
  session.moveSelection(1);
  session.addBadge("cost", "  ");
  session.bringToFront("b3");
  session.nudge(-1000, 0); // Already at the left edge.
  session.setOrientation(chart.orientation);
  select({ type: "lane", id: lane });
  session.moveSelection(-1);
  session.rename({ type: "lane", id: lane }, "  ");
  session.rename({ type: "lane", id: lane }, ` ${chart.lanes[0].name} `);
  assert.deepEqual(updates(), []);

  select(box("b1"));
  session.groupSelection();
  updates();
  session.setGroupStyle("bracket");
  assert.deepEqual(updates(), []);
});

test("bringing a covered box to the front is an edit", () => {
  const { session, updates, chart } = setup();
  session.bringToFront("b1");
  assert.deepEqual(updates(), [EDIT]);
  assert.deepEqual(chart.boxes.map((b) => b.id), ["b2", "b3", "b1"]);
});

test("moving a box drops it in front, as one edit", () => {
  const { session, updates, chart } = setup();
  session.moveBox("b1", chart.lanes[1].id, 300, 40);
  assert.deepEqual(updates(), [EDIT]);
  const moved = chart.boxes.at(-1);
  assert.deepEqual([moved.id, moved.lane, moved.x, moved.y], ["b1", chart.lanes[1].id, 300, 40]);
});

test("deleting leaves nothing selected that's gone", () => {
  const { session, updates, select, chart, lane } = setup();
  session.connect({ box: "b1", side: "right" }, { box: "b2", side: "left" });
  select(box("b1"));
  session.deleteSelection();
  assert.deepEqual(updates(), [BOTH]);
  assert.equal(session.selection, null);
  assert.equal(chart.edges.length, 0);

  select({ type: "boxes", ids: ["b2", "b3"] });
  session.groupSelection();
  session.deleteSelection(); // Only the group.
  assert.equal(chart.boxes.length, 2);
  assert.equal(session.selection, null);

  select({ type: "lane", id: lane });
  session.deleteSelection();
  assert.equal(chart.boxes.length, 0);
  assert.equal(session.selection, null);
});

test("the last lane can't be deleted, and stays selected", () => {
  const { session, updates, select, chart, lane } = setup();
  chart.lanes.length = 1;
  select({ type: "lane", id: lane });
  session.deleteSelection();
  assert.deepEqual(updates(), []);
  assert.deepEqual(session.selection, { type: "lane", id: lane });
});

test("with nothing selected, commands on the selection do nothing", () => {
  const { session, updates } = setup();
  session.deleteSelection();
  session.setColor("#ffffff");
  session.setShape("diamond");
  session.setGroupStyle("outline");
  session.moveSelection(1);
  session.addBadge("cost", "1");
  session.groupSelection();
  session.addItem();
  session.addSection();
  assert.equal(session.nudge(10, 0), false);
  assert.deepEqual(updates(), []);
});

test("shift-clicking builds a selection of boxes", () => {
  const { session } = setup();
  session.toggleBox("b1");
  assert.deepEqual(session.selection, box("b1"));
  session.toggleBox("b2");
  assert.deepEqual(session.selection, { type: "boxes", ids: ["b1", "b2"] });
  session.toggleBox("b1");
  assert.deepEqual(session.selection, box("b2"));
  session.toggleBox("b2");
  assert.equal(session.selection, null);
});

test("shift-clicking with a group selected changes its boxes", () => {
  const { session, updates, select, chart } = setup();
  select(box("b1"));
  session.groupSelection();
  updates();
  session.toggleBox("b2");
  assert.deepEqual(chart.groups[0].boxes, ["b1", "b2"]);
  session.toggleBox("b1");
  assert.deepEqual(updates(), [EDIT, EDIT]);
  session.toggleBox("b2"); // The last one takes the group with it.
  assert.deepEqual(updates(), [BOTH]);
  assert.equal(chart.groups.length, 0);
  assert.equal(session.selection, null);
});

test("removing the selected badge selects what it was on", () => {
  const { session, updates, select, chart } = setup();
  select(box("b1"));
  session.addBadge("cost", "1 Rage");
  session.addBadge("cost", "2 Ki");
  const [rage, ki] = chart.boxes[0].badges;
  select({ type: "badge", owner: "b1", index: 0 });
  assert.equal(session.selected(), rage);
  session.setBadgeText("b1", rage, "3 Rage");
  assert.deepEqual(updates(), [EDIT]);
  session.setBadgeText("b1", rage, "");
  assert.deepEqual(updates(), [BOTH]);
  assert.deepEqual(session.selection, box("b1"));
  session.setBadgeText("b1", rage, "too late");
  assert.deepEqual(updates(), []);

  select({ type: "badge", owner: "b1", index: 0 });
  session.deleteSelection();
  assert.deepEqual(session.selection, box("b1"));
  assert.equal(chart.boxes[0].badges.includes(ki), false);
});

test("a field changes the thing it was made for, whatever is selected", () => {
  const { session, updates, select, chart, lane } = setup();
  select(box("b2"));
  session.setCount("b1", 3);
  session.setText("b1", "Axe");
  session.rename({ type: "lane", id: lane }, " Opening ");
  assert.deepEqual(updates(), [EDIT, EDIT, EDIT]);
  assert.deepEqual([chart.boxes[0].count, chart.boxes[0].text, chart.boxes[1].count], [3, "Axe", undefined]);
  assert.equal(chart.lanes[0].name, "Opening");

  // And nothing once that's gone.
  const gone = { type: "lane", id: "l99" };
  assert.equal(session.nameOf(gone), null);
  session.rename(gone, "Lost");
  session.setText("b99", "Lost");
  session.setCount("b99", 2);
  assert.deepEqual(updates(), []);
});

test("group and arrow labels can be emptied", () => {
  const { session, select, chart } = setup();
  session.connect({ box: "b1", side: "right" }, { box: "b2", side: "left" });
  select(box("b1"));
  session.groupSelection();
  for (const ref of [{ type: "edge", id: chart.edges[0].id }, session.selection]) {
    session.rename(ref, "yes");
    assert.equal(session.nameOf(ref), "yes");
    session.rename(ref, "");
    assert.equal(session.nameOf(ref), "");
  }
});

test("a new card goes to the drop point, the selected lane, or right of the selected box", () => {
  const { session, select, chart } = setup();
  const card = { text: "", color: null };
  const second = chart.lanes[1].id;
  assert.equal(session.addCard(card, { at: { x: 500, y: 60 }, viewY: 9999 }).lane, chart.lanes[0].id);
  select({ type: "lane", id: second });
  const first = session.addCard(card, { viewY: 0 });
  const next = session.addCard(card, { viewY: 0 });
  assert.deepEqual([first.lane, next.lane], [second, second]);
  assert.equal(next.y, first.y);
  assert.ok(next.x >= first.x + first.w);
});

test("the tracker column: items are added, moved, and go with it", () => {
  const { session, updates, chart } = setup();
  session.addTrackerColumn();
  assert.deepEqual(updates(), [BOTH]);
  const section = chart.sidebar.sections[0];
  session.select({ type: "section", id: section.id });
  const one = session.addItem();
  const two = session.addItem(); // After the selected one.
  assert.deepEqual(section.items, [one, two]);
  session.moveSelection(-1);
  assert.deepEqual(section.items, [two, one]);
  session.setCount(two.id, 50);
  assert.equal(two.count, 20);
  session.select({ type: "sidebar", id: "sidebar" });
  session.deleteSelection();
  assert.equal(chart.sidebar, null);
  assert.equal(session.selection, null);
});

test("resizing a box is an edit only if its size changes", () => {
  const { session, updates, chart } = setup();
  const { w, h } = chart.boxes[0];
  session.resizeBox("b1", w + 1, h);
  assert.deepEqual(updates(), []);
  session.resizeBox("b1", w + 40, h + 40);
  assert.deepEqual(updates(), [EDIT]);
  assert.deepEqual([chart.boxes[0].w, chart.boxes[0].h], [w + 40, h + 40]);
});

// ---- undo and redo ---------------------------------------------------------

test("undo and redo step through edits, on the same chart object", () => {
  const { session, updates, chart } = setup();
  const states = [structuredClone(chart)];
  const edits = [
    () => session.setText("b1", "Axe"),
    () => session.connect({ box: "b1", side: "right" }, { box: "b2", side: "left" }),
    () => session.addTrackerColumn(),
    () => session.setOrientation("portrait"),
    () => { session.select(box("b2")); session.deleteSelection(); },
  ];
  for (const edit of edits) {
    edit();
    states.push(structuredClone(chart));
  }
  assert.equal(session.canRedo, false);
  updates();
  for (let i = edits.length - 1; i >= 0; i--) {
    session.undo();
    assert.deepEqual(chart, states[i]);
    assert.deepEqual(updates(), [BOTH]);
  }
  assert.equal(session.canUndo, false);
  for (let i = 1; i < states.length; i++) {
    session.redo();
    assert.deepEqual(chart, states[i]);
  }
  assert.equal(session.canRedo, false);
});

test("with nothing to undo or redo, nothing happens", () => {
  const { session, updates } = setup();
  session.undo();
  session.redo();
  session.select(box("b1"));
  session.setShape("rect"); // It is already.
  assert.equal(session.canUndo, false);
  assert.deepEqual(updates(), [SELECT]);
});

test("a new edit leaves nothing to redo, but selecting does", () => {
  const { session } = setup();
  session.setText("b1", "Axe");
  session.undo();
  session.select(box("b2"));
  assert.equal(session.canRedo, true);
  session.setText("b2", "Bow");
  assert.equal(session.canRedo, false);
});

test("undo keeps the selection when it's still there", () => {
  const { session, chart } = setup();
  session.select(box("b1"));
  session.addBadge("cost", "1");
  session.addBadge("cost", "2");
  session.select({ type: "badge", owner: "b1", index: 0 });
  session.undo();
  assert.deepEqual(session.selection, box("b1"), "a badge gives way to its box");
  assert.equal(session.selected(), chart.boxes[0], "found in the chart as it is now");

  const card = session.addCard({ text: "New", color: null }, { viewY: 0 });
  assert.deepEqual(session.selection, box(card.id));
  session.undo();
  assert.equal(session.selection, null);
});

test("a run of nudges is undone at once", () => {
  const { session, chart, wait } = setup();
  const { y } = chart.boxes[0];
  session.select(box("b1"));
  for (let i = 0; i < 5; i++) {
    session.nudge(0, 10);
    wait(100);
  }
  wait(2000);
  session.nudge(0, 10); // After a pause.
  session.select(box("b2"));
  session.nudge(0, 10); // Another box.
  session.undo();
  assert.deepEqual([chart.boxes[0].y, chart.boxes[1].y], [y + 60, y]);
  session.undo();
  assert.equal(chart.boxes[0].y, y + 50);
  session.undo();
  assert.equal(chart.boxes[0].y, y);
  assert.equal(session.canUndo, false);
});

test("a nudge right after undo is its own edit", () => {
  const { session, chart } = setup();
  session.setText("b1", "Axe");
  session.select(box("b1"));
  session.nudge(0, 10);
  session.undo();
  session.nudge(0, 10);
  session.undo();
  assert.equal(chart.boxes[0].text, "Axe");
});

test("only so many edits are kept", () => {
  const { session, chart } = setup();
  for (let i = 0; i < MAX_UNDO + 5; i++) session.setText("b1", `v${i}`);
  while (session.canUndo) session.undo();
  assert.equal(chart.boxes[0].text, "v4");
});
