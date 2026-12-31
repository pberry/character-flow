import { test } from "node:test";
import assert from "node:assert/strict";
import { startConnect, startMove, startResize } from "../../app/static/js/drag.js";
import { layoutChart } from "../../app/static/js/layout.js";
import { addBox, newChart } from "../../app/static/js/model.js";
import { createSession } from "../../app/static/js/session.js";

// Boxes b1, b2… at these x positions in the first lane, each 160 by 70.
function setup(xs = [20, 220, 420], orientation = "landscape") {
  const chart = newChart();
  for (const x of xs) addBox(chart, { lane: chart.lanes[0].id, x, y: 20 });
  chart.orientation = orientation;
  const updates = [];
  const session = createSession(chart, { onUpdate: (u) => updates.push(u) });
  const saved = JSON.stringify(chart);
  return {
    chart, session, updates,
    layout: layoutChart(chart),
    unchanged: () => JSON.stringify(chart) === saved && updates.length === 0,
  };
}

const ids = (layout) => layout.boxes.map((b) => b.id);
const shown = (drag, id) => drag.layout().boxes.find((b) => b.id === id);

test("no drag touches the chart before it's dropped, so forgetting it cancels it", () => {
  const { session, layout, unchanged } = setup();
  const start = { x: 100, y: 50 };
  for (const drag of [
    startMove(session, layout, "b1", start),
    startResize(session, "b1", start),
    startConnect(session, "b1", "right", start),
  ]) {
    assert.equal(drag.to({ x: 300, y: 250 }), true);
    drag.layout();
    assert.ok(unchanged());
  }
});

test("a click that never becomes a drag isn't an edit", () => {
  const { session, layout, unchanged } = setup();
  const start = { x: 100, y: 50 };
  const nearby = { x: 102, y: 51 };
  for (const drag of [startMove(session, layout, "b1", start), startResize(session, "b1", start)]) {
    assert.equal(drag.to(nearby), false);
    drag.drop(nearby);
  }
  startConnect(session, "b1", "right", start).drop(nearby); // Back on the same box.
  assert.ok(unchanged());
});

test("a moved box floats over the others while the lanes stay put, then lands in one edit", () => {
  const { session, chart, layout, updates } = setup();
  const second = layout.lanes[1];
  const drag = startMove(session, layout, "b1", { x: 100, y: 50 });
  assert.equal(drag.dropLane, null);
  assert.deepEqual(ids(drag.layout()), ["b1", "b2", "b3"]);

  const point = { x: 200, y: 50 + second.top };
  drag.to(point);
  assert.equal(drag.dropLane, second.id);
  assert.deepEqual(ids(drag.layout()), ["b2", "b3", "b1"]);
  assert.deepEqual(drag.layout().lanes.map((l) => l.top), layout.lanes.map((l) => l.top));
  const preview = shown(drag, "b1");

  drag.drop(point);
  assert.deepEqual(updates, [{ edited: true, selected: false }]);
  const landed = chart.boxes.at(-1);
  assert.deepEqual([landed.id, landed.lane], ["b1", second.id]);
  assert.deepEqual([landed.x, landed.y + second.top], [preview.x, preview.y]);
});

test("a box can't be moved past the page edge", () => {
  const { session, layout } = setup();
  const drag = startMove(session, layout, "b1", { x: 100, y: 50 });
  drag.to({ x: 5000, y: 50 });
  assert.equal(shown(drag, "b1").x + 160, 980);
});

test("a resize shows its size and makes room for it, then is one edit", () => {
  const { session, chart, layout, updates } = setup();
  const drag = startResize(session, "b1", { x: 180, y: 90 });
  drag.to({ x: 210, y: 290 });
  const { w, h } = shown(drag, "b1");
  assert.deepEqual([w, h], [190, 270]);
  assert.ok(drag.layout().lanes[1].top > layout.lanes[1].top);
  drag.drop();
  assert.deepEqual([chart.boxes[0].w, chart.boxes[0].h], [190, 270]);
  assert.equal(updates.length, 1);
});

test("the page edge holds while a resize would move it", () => {
  // Portrait, with b2 past the portrait edge, so the chart has the wide one.
  const { session, chart, layout } = setup([20, 600], "portrait");
  assert.equal(layout.wide, true);
  const drag = startResize(session, "b2", { x: 760, y: 90 });
  drag.to({ x: 660, y: 90 });
  assert.equal(shown(drag, "b2").w, 60);
  assert.equal(drag.layout().wide, true, "every box fits now, but the edge waits for the drop");
  drag.to({ x: 5000, y: 90 });
  assert.equal(shown(drag, "b2").w, 380, "the same drag can still grow the box back");
  drag.to({ x: 660, y: 90 });
  drag.drop();
  assert.equal(layoutChart(chart).wide, false);
});

test("an arrow is drawn to the box under the pointer, on its nearest side", () => {
  const { session, chart, updates } = setup();
  const start = { x: 180, y: 55 };
  const drag = startConnect(session, "b1", "right", start);
  assert.deepEqual(drag.connect, { from: { box: "b1", side: "right" }, pt: start, target: null });
  const point = { x: 230, y: 55 };
  drag.to(point);
  assert.equal(drag.connect.target, "b2");
  drag.drop(point);
  assert.equal(updates.length, 1);
  assert.deepEqual(chart.edges[0].to, { box: "b2", side: "left" });
});

test("an arrow dropped on nothing isn't kept", () => {
  const { session, unchanged } = setup();
  startConnect(session, "b1", "right", { x: 180, y: 55 }).drop({ x: 900, y: 55 });
  assert.ok(unchanged());
});

test("deleting the box in the middle of a drag leaves nothing to drop", () => {
  const { session, chart, layout } = setup();
  const start = { x: 100, y: 50 };
  const drags = [
    startMove(session, layout, "b1", start),
    startResize(session, "b1", start),
    startConnect(session, "b1", "right", start),
  ];
  const point = { x: 300, y: 50 };
  for (const drag of drags) drag.to(point);
  session.select({ type: "box", id: "b1" });
  session.deleteSelection();
  const left = JSON.stringify(chart);
  for (const drag of drags) {
    drag.to({ x: 310, y: 60 });
    drag.layout();
    drag.drop(point);
  }
  assert.equal(drags[2].connect, null);
  assert.equal(JSON.stringify(chart), left);
});
