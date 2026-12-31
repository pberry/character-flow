import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHART_VERSION, newChart, normalizeChart, openChart, abilityModifier, formatModifier, addBox, moveBox, resizeBox, fitSize, MIN_H,
  deleteBox, addEdge, deleteEdge, updateEdge, nextId, paletteGroups, bringToFront, MIN_W,
  addLane, updateLane, moveLane, deleteLane, boxesInLane, defaultLanes, defaultCharacter, setShape, shapeSize, setSidebar,
  nudgeBoxes, setBoxCount,
} from "../../app/static/js/model.js";
import { MAX_COUNT, layoutTicks } from "../../app/static/js/ticks.js";
import { BOX_MAX_RIGHT, boxMaxRight } from "../../app/static/js/layout.js";

test("ability modifiers", () => {
  assert.equal(abilityModifier(10), 0);
  assert.equal(abilityModifier(11), 0);
  assert.equal(abilityModifier(9), -1);
  assert.equal(abilityModifier(18), 4);
  assert.equal(abilityModifier(1), -5);
  assert.equal(abilityModifier("x"), 0);
  assert.equal(formatModifier(3), "+3");
  assert.equal(formatModifier(0), "+0");
  assert.equal(formatModifier(-1), "-1");
});

test("ids increment past existing ones", () => {
  assert.equal(nextId("b", []), "b1");
  assert.equal(nextId("b", [{ id: "b1" }, { id: "b7" }, { id: "e9" }]), "b8");
});

test("boxes snap to grid, stay inside their lane, and enforce minimum size", () => {
  const c = newChart();
  const b = addBox(c, { x: 43, y: 27 });
  assert.equal(b.lane, "l1");
  assert.equal(b.x, 40);
  assert.equal(b.y, 30);
  moveBox(c, b.id, "l3", 104, 96);
  assert.deepEqual([b.lane, b.x, b.y], ["l3", 100, 100]);
  moveBox(c, b.id, "l3", -500, -40);
  assert.deepEqual([b.x, b.y], [20, 10]);
  resizeBox(c, b.id, 5, 5);
  assert.equal(b.w, MIN_W);
});

test("boxes can't move or grow past the page's right edge", () => {
  const c = newChart();
  const b = addBox(c, { x: 5000 });
  assert.equal(b.x + b.w, BOX_MAX_RIGHT);
  moveBox(c, b.id, "l1", 400, 10);
  resizeBox(c, b.id, 5000, 70);
  assert.equal(b.x + b.w, BOX_MAX_RIGHT);
  moveBox(c, b.id, "l1", 5000, 10);
  assert.equal(b.x + b.w, BOX_MAX_RIGHT);
});

test("nudging moves boxes together and stops at the lane and page edges", () => {
  const c = newChart();
  const a = addBox(c, { x: 40, y: 30, shape: "diamond" });
  const b = addBox(c, { x: 300, y: 50, lane: "l2" });
  nudgeBoxes(c, [a.id], 10, -10);
  assert.deepEqual([a.lane, a.x, a.y], ["l1", 50, 20]);
  // The step shrinks for the whole selection, so spacing is kept.
  nudgeBoxes(c, [a.id, b.id], -50, -50);
  assert.deepEqual([a.x, a.y, b.x, b.y], [20, 10, 270, 40]);
  nudgeBoxes(c, [b.id], 5000, 0);
  assert.equal(b.x + b.w, BOX_MAX_RIGHT);
  assert.equal(b.lane, "l2");
  assert.deepEqual(nudgeBoxes(c, ["nope"], 10, 0), []);
});

test("normalizeChart pulls off-page boxes back onto the page", () => {
  const c = normalizeChart({ boxes: [{ id: "b1", lane: "l1", x: 3000, y: 10, w: 160, h: 70 }] });
  assert.equal(c.boxes[0].x + c.boxes[0].w, BOX_MAX_RIGHT);
});

test("edges reject self loops, duplicates and unknown boxes", () => {
  const c = newChart();
  const a = addBox(c), b = addBox(c, { x: 300 });
  const from = { box: a.id, side: "right" }, to = { box: b.id, side: "left" };
  assert.ok(addEdge(c, from, to));
  assert.equal(addEdge(c, from, to), null);
  assert.equal(addEdge(c, from, { box: a.id, side: "left" }), null);
  assert.equal(addEdge(c, from, { box: "nope", side: "left" }), null);
  assert.equal(c.edges.length, 1);
});

test("deleting a box removes its edges", () => {
  const c = newChart();
  const a = addBox(c), b = addBox(c), d = addBox(c);
  addEdge(c, { box: a.id, side: "right" }, { box: b.id, side: "left" });
  addEdge(c, { box: b.id, side: "right" }, { box: d.id, side: "left" });
  deleteBox(c, a.id);
  assert.equal(c.edges.length, 1);
  assert.equal(c.boxes.length, 2);
});

test("edge label update and delete", () => {
  const c = newChart();
  const a = addBox(c), b = addBox(c);
  const e = addEdge(c, { box: a.id, side: "right" }, { box: b.id, side: "left" });
  updateEdge(c, e.id, { label: "yes" });
  assert.equal(c.edges[0].label, "yes");
  deleteEdge(c, e.id);
  assert.equal(c.edges.length, 0);
});

test("bringToFront moves box to end", () => {
  const c = newChart();
  const a = addBox(c);
  addBox(c);
  bringToFront(c, a.id);
  assert.equal(c.boxes.at(-1).id, a.id);
});

test("normalizeChart fills defaults and drops dangling edges", () => {
  const c = normalizeChart({ boxes: [{ id: "b1" }], edges: [{ from: { box: "b1" }, to: { box: "b9" } }] });
  assert.equal(c.character.abilities.length, 6);
  assert.equal(c.edges.length, 0);
  assert.equal(c.lanes.length, 5);
  assert.equal(c.boxes[0].lane, "l1");
  assert.deepEqual(normalizeChart(null).boxes, []);
});

test("palette groups come from character answers", () => {
  const groups = paletteGroups({
    weapons: [{ name: "Longsword", notes: "1d8+3" }, { name: "  " }],
    spells: [],
    features: [{ name: "Second Wind" }],
  });
  const titles = groups.map((g) => g.title);
  assert.deepEqual(titles, ["Flow", "Weapons", "Features"]);
  assert.equal(groups[0].items.find((i) => i.label === "Blank box").color, null);
  const sword = groups[1].items[0];
  assert.equal(sword.text, "Longsword\n1d8+3");
  assert.equal(groups[1].items.length, 1);
});

test("new charts start with the five default lanes", () => {
  assert.deepEqual(newChart().lanes, defaultLanes());
  assert.deepEqual(defaultLanes().map((l) => l.id), ["l1", "l2", "l3", "l4", "l5"]);
});

test("add, rename, recolor and reorder lanes", () => {
  const c = newChart();
  const lane = addLane(c, "l2", { name: "Movement" });
  assert.equal(lane.id, "l6");
  assert.deepEqual(c.lanes.map((l) => l.id), ["l1", "l2", "l6", "l3", "l4", "l5"]);
  updateLane(c, "l6", { name: "Move", color: "#ffffff" });
  assert.equal(c.lanes[2].name, "Move");
  assert.ok(moveLane(c, "l6", -1));
  assert.deepEqual(c.lanes.slice(0, 3).map((l) => l.id), ["l1", "l6", "l2"]);
  assert.ok(!moveLane(c, "l1", -1));
  assert.ok(!moveLane(c, "l5", 1));
  assert.equal(addLane(c).id, "l7");
  assert.equal(c.lanes.at(-1).id, "l7");
});

test("deleting a lane removes its boxes and their arrows, but never the last lane", () => {
  const c = newChart();
  const a = addBox(c, { lane: "l2" }), b = addBox(c, { lane: "l3" });
  addEdge(c, { box: b.id, side: "top" }, { box: a.id, side: "bottom" });
  assert.ok(deleteLane(c, "l2"));
  assert.equal(c.lanes.length, 4);
  assert.deepEqual(c.boxes.map((x) => x.id), [b.id]);
  assert.equal(c.edges.length, 0);
  assert.equal(boxesInLane(c, "l3").length, 1);
  for (const id of ["l1", "l3", "l4"]) deleteLane(c, id);
  assert.ok(!deleteLane(c, "l5"));
  assert.equal(c.lanes.length, 1);
});

test("boxes default to rectangles; shaped boxes get a shape-sized default", () => {
  const c = newChart();
  assert.equal(addBox(c).shape, "rect");
  const star = addBox(c, { shape: "star" });
  assert.deepEqual([star.shape, star.w, star.h], ["star", 160, 140]);
  assert.equal(addBox(c, { shape: "bogus" }).shape, "rect");
  assert.deepEqual(shapeSize("rect"), { w: 160, h: 70 });
});

test("setShape grows a box to the shape's minimum, never shrinks it", () => {
  const c = newChart();
  const b = addBox(c, { w: 300, h: 70 });
  setShape(c, b.id, "diamond");
  assert.deepEqual([b.shape, b.w, b.h], ["diamond", 300, 90]);
  setShape(c, b.id, "rect");
  assert.deepEqual([b.shape, b.w, b.h], ["rect", 300, 90]);
  assert.equal(setShape(c, b.id, "hexagon"), null);
  assert.equal(b.shape, "rect");
});

test("normalizeChart gives old or unknown boxes the rectangle shape", () => {
  const c = normalizeChart({
    lanes: defaultLanes(),
    boxes: [
      { id: "b1", lane: "l1", x: 20, y: 10, w: 160, h: 70 },
      { id: "b2", lane: "l1", x: 220, y: 10, w: 160, h: 70, shape: "blob" },
      { id: "b3", lane: "l1", x: 420, y: 10, w: 160, h: 90, shape: "diamond" },
    ],
  });
  assert.deepEqual(c.boxes.map((b) => b.shape), ["rect", "rect", "diamond"]);
});

test("the Decision? palette card is a diamond", () => {
  const flow = paletteGroups(defaultCharacter()).find((g) => g.title === "Flow");
  assert.equal(flow.items.find((i) => i.label === "Decision?").shape, "diamond");
});

test("normalizeChart keeps valid badges and drops the rest", () => {
  const c = normalizeChart({
    lanes: defaultLanes(),
    boxes: [
      { id: "b1", lane: "l1", x: 20, y: 10, w: 160, h: 70 },
      {
        id: "b2", lane: "l1", x: 220, y: 10, w: 160, h: 70,
        badges: [{ type: "cost", text: " 1 FP " }, { type: "zap", text: "x" }, { type: "duration", text: "" }, null],
      },
    ],
  });
  assert.deepEqual(c.boxes[0].badges, []);
  assert.deepEqual(c.boxes[1].badges, [{ type: "cost", text: "1 FP" }]);
});

test("turning on the tracker column pulls boxes past the narrower page back in", () => {
  const c = newChart();
  assert.equal(c.sidebar, null);
  const far = addBox(c, { x: 820, w: 160 });
  const wide = addBox(c, { x: 20, y: 200, w: 900 });
  const near = addBox(c, { x: 100, y: 400 });
  setSidebar(c, true);
  assert.deepEqual(c.sidebar.sections.length, 4);
  assert.equal(far.x + far.w, BOX_MAX_RIGHT - 200);
  assert.deepEqual([wide.x, wide.w], [20, BOX_MAX_RIGHT - 200 - 20]);
  assert.equal(near.x, 100, "boxes that fit stay put");
  // New and moved boxes respect the narrower page too.
  assert.equal(addBox(c, { x: 5000 }).x + 160, BOX_MAX_RIGHT - 200);
  setSidebar(c, false);
  assert.equal(c.sidebar, null);
});

test("normalizeChart keeps a valid tracker column and pulls boxes onto the narrower page", () => {
  const c = normalizeChart({
    lanes: defaultLanes(),
    boxes: [{ id: "b1", lane: "l1", x: 800, y: 10, w: 160, h: 70 }],
    sidebar: { sections: [{ id: "s1", name: "Gear", items: [{ id: "t1", text: "Boots", count: 2 }] }] },
  });
  assert.equal(c.sidebar.sections[0].items[0].count, 2);
  assert.equal(c.boxes[0].x + c.boxes[0].w, BOX_MAX_RIGHT - 200);
  assert.equal(normalizeChart({}).sidebar, null);
});

const portraitChart = (xs, extra = {}) => ({
  ...newChart(), orientation: "portrait", ...extra,
  boxes: xs.map((x, i) => ({ id: `b${i + 1}`, lane: "l1", x, y: 10, w: 160, h: 70, text: "", badges: [] })),
});
const xs = (c) => c.boxes.map((b) => b.x);

test("loading a wide portrait chart moves nothing", () => {
  assert.deepEqual(xs(normalizeChart(portraitChart([20, 220, 420, 620, 820]))), [20, 220, 420, 620, 820]);
  // Past the landscape edge is still off the page.
  assert.deepEqual(xs(normalizeChart(portraitChart([20, 2000]))), [20, 820]);
});

test("adding the tracker column in portrait goes wide instead of stacking boxes", () => {
  const c = portraitChart([20, 220, 420]);
  assert.equal(boxMaxRight(c), 700);
  setSidebar(c, true);
  assert.deepEqual(xs(c), [20, 220, 420]);
  assert.equal(boxMaxRight(c), 780);
  setSidebar(c, false);
  assert.equal(boxMaxRight(c), 700);
});

test("portrait boxes stop at the portrait edge", () => {
  const c = portraitChart([20]);
  assert.equal(addBox(c, { x: 5000 }).x + 160, 700);
  assert.equal(moveBox(c, "b1", "l1", 5000, 200).x, 540);
  nudgeBoxes(c, ["b1"], 50, 0);
  assert.equal(c.boxes[0].x, 540);
  assert.equal(resizeBox(c, "b1", 5000, 70).w, 160);
});

test("fitSize says what size a box would get, and leaves it alone", () => {
  const c = portraitChart([20, 600]);
  assert.equal(boxMaxRight(c), BOX_MAX_RIGHT);
  const { w, h } = c.boxes[1];
  assert.deepEqual(fitSize(c, "b2", 5000, 1), { w: BOX_MAX_RIGHT - 600, h: MIN_H });
  assert.deepEqual([c.boxes[1].w, c.boxes[1].h], [w, h]);
  assert.equal(fitSize(c, "b99", 100, 100), null);
});

test("charts default to landscape printing; unknown orientations fall back to it", () => {
  assert.equal(newChart().orientation, "landscape");
  assert.equal(normalizeChart({}).orientation, "landscape");
  assert.equal(normalizeChart({ orientation: "sideways" }).orientation, "landscape");
  assert.equal(normalizeChart({ orientation: "portrait" }).orientation, "portrait");
});

test("boxes have no tick circles by default", () => {
  const c = newChart();
  const b = addBox(c, {});
  assert.equal(b.count, undefined);
  assert.equal(normalizeChart(c).boxes[0].count, undefined);
});

test("setBoxCount grows the box so its text keeps its room, and shrinks it back", () => {
  const c = newChart();
  const b = addBox(c, {});
  const h0 = b.h;
  const text0 = layoutTicks(b).text.h;
  setBoxCount(c, b.id, 3);
  assert.equal(b.count, 3);
  assert.ok(b.h > h0);
  assert.ok(layoutTicks(b).text.h >= text0 - 0.5);
  setBoxCount(c, b.id, 0);
  assert.equal(b.count, undefined);
  assert.equal(b.h, h0);
  setBoxCount(c, b.id, 500);
  assert.equal(b.count, MAX_COUNT);
  setBoxCount(c, b.id, "4");
  assert.equal(b.count, 4);
  assert.equal(setBoxCount(c, "nope", 2), null);
});

test("a box with tick circles can't be resized too short for them", () => {
  const c = newChart();
  const b = addBox(c, {});
  setBoxCount(c, b.id, MAX_COUNT);
  resizeBox(c, b.id, 80, 10);
  assert.equal(layoutTicks(b).ticks.length, MAX_COUNT);
  assert.ok(layoutTicks(b).text.h >= 17.5);
});

test("changing shape keeps room for the tick circles", () => {
  const c = newChart();
  const b = addBox(c, {});
  setBoxCount(c, b.id, 8);
  setShape(c, b.id, "document");
  assert.ok(layoutTicks(b).text.h >= 17.5);
});

test("normalizeChart cleans up box counts and fits them", () => {
  const c = newChart();
  const lane = c.lanes[0].id;
  c.boxes = [
    { id: "b1", lane, x: 20, y: 10, w: 160, h: 30, text: "", color: "#fff", count: 12.9 },
    { id: "b2", lane, x: 220, y: 10, w: 160, h: 70, text: "", color: "#fff", count: -1 },
    { id: "b3", lane, x: 420, y: 10, w: 160, h: 70, text: "", color: "#fff", count: 999 },
  ];
  const [b1, b2, b3] = normalizeChart(c).boxes;
  assert.equal(b1.count, 12);
  assert.ok(layoutTicks(b1).text.h >= 17.5);
  assert.equal(b2.count, undefined);
  assert.equal(b3.count, MAX_COUNT);
});

test("openChart refuses a chart from a newer version and opens the rest", () => {
  assert.throws(() => openChart({ ...newChart(), version: CHART_VERSION + 1 }), /newer version of Character Flow.*Reload/);
  assert.equal(openChart(newChart()).version, CHART_VERSION);
  // Data from before versions were written, or none at all, is filled in.
  assert.equal(openChart({}).version, CHART_VERSION);
  assert.equal(openChart(null).version, CHART_VERSION);
});

test("normalizeChart keeps fields it doesn't know on every part of a chart", () => {
  const glow = { glow: true };
  const badges = [{ type: "cost", text: "1", ...glow }];
  const c = normalizeChart({
    ...newChart(), ...glow,
    lanes: [{ id: "l1", name: "Attack", color: "#fecaca", badges, ...glow }],
    boxes: ["b1", "b2"].map((id) => ({ id, lane: "l1", x: 20, y: 10, w: 160, h: 70, text: "", color: "#ffffff", badges, ...glow })),
    edges: [{ id: "e1", from: { box: "b1", side: "right" }, to: { box: "b2", side: "left" }, ...glow }],
    groups: [{ id: "g1", boxes: ["b1"], label: "", style: "bracket", ...glow }],
    sidebar: { ...glow, sections: [{ id: "s1", name: "Gear", ...glow, items: [{ id: "i1", text: "Rope", count: 0, badges, ...glow }] }] },
  });
  const [section] = c.sidebar.sections;
  const parts = {
    chart: c, lane: c.lanes[0], "lane badge": c.lanes[0].badges[0], box: c.boxes[0], "box badge": c.boxes[0].badges[0],
    arrow: c.edges[0], group: c.groups[0], "tracker column": c.sidebar, section, item: section.items[0],
    "item badge": section.items[0].badges[0],
  };
  for (const [name, part] of Object.entries(parts)) assert.equal(part.glow, true, name);
});

test("a tracker item's invalid color is dropped", () => {
  const items = [{ id: "i1", text: "Rope", color: "blue" }, { id: "i2", text: "Torch", color: "#fecaca" }];
  const c = normalizeChart({ ...newChart(), sidebar: { sections: [{ id: "s1", name: "Gear", items }] } });
  assert.deepEqual(c.sidebar.sections[0].items.map((i) => i.color), [undefined, "#fecaca"]);
});
