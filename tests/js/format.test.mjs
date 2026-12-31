import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isNewerVersion, openChart, readChart } from "../../app/static/js/format.js";
import { edgePoints } from "../../app/static/js/geometry.js";
import { BOX_MAX_RIGHT, layoutChart, printPages } from "../../app/static/js/layout.js";
import { CHART_VERSION, defaultLanes, newChart, paletteGroups } from "../../app/static/js/model.js";
import { MAX_COUNT, layoutTicks } from "../../app/static/js/ticks.js";

const readData = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")).data;
const fixture = () => readData("./fixtures/chart-v2.json");

// ---- opening a stored chart, whatever state it's in ------------------------

const portraitChart = (xs, extra = {}) => ({
  ...newChart(), orientation: "portrait", ...extra,
  boxes: xs.map((x, i) => ({ id: `b${i + 1}`, lane: "l1", x, y: 10, w: 160, h: 70, text: "", badges: [] })),
});
const xs = (c) => c.boxes.map((b) => b.x);

test("opening a chart pulls off-page boxes back onto the page", () => {
  const c = openChart({ boxes: [{ id: "b1", lane: "l1", x: 3000, y: 10, w: 160, h: 70 }] });
  assert.equal(c.boxes[0].x + c.boxes[0].w, BOX_MAX_RIGHT);
});

test("opening a chart fills defaults and drops dangling edges", () => {
  const c = openChart({ boxes: [{ id: "b1" }], edges: [{ from: { box: "b1" }, to: { box: "b9" } }] });
  assert.equal(c.character.abilities.length, 6);
  assert.equal(c.edges.length, 0);
  assert.equal(c.lanes.length, 5);
  assert.equal(c.boxes[0].lane, "l1");
  assert.deepEqual(openChart(null).boxes, []);
});

test("opening a chart gives old or unknown boxes the rectangle shape", () => {
  const c = openChart({
    lanes: defaultLanes(),
    boxes: [
      { id: "b1", lane: "l1", x: 20, y: 10, w: 160, h: 70 },
      { id: "b2", lane: "l1", x: 220, y: 10, w: 160, h: 70, shape: "blob" },
      { id: "b3", lane: "l1", x: 420, y: 10, w: 160, h: 90, shape: "diamond" },
    ],
  });
  assert.deepEqual(c.boxes.map((b) => b.shape), ["rect", "rect", "diamond"]);
});

test("opening a chart keeps valid badges and drops the rest", () => {
  const c = openChart({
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

test("opening a chart keeps a valid tracker column and pulls boxes onto the narrower page", () => {
  const c = openChart({
    lanes: defaultLanes(),
    boxes: [{ id: "b1", lane: "l1", x: 800, y: 10, w: 160, h: 70 }],
    sidebar: { sections: [{ id: "s1", name: "Gear", items: [{ id: "t1", text: "Boots", count: 2 }] }] },
  });
  assert.equal(c.sidebar.sections[0].items[0].count, 2);
  assert.equal(c.boxes[0].x + c.boxes[0].w, BOX_MAX_RIGHT - 200);
  assert.equal(openChart({}).sidebar, null);
});

test("loading a wide portrait chart moves nothing", () => {
  assert.deepEqual(xs(openChart(portraitChart([20, 220, 420, 620, 820]))), [20, 220, 420, 620, 820]);
  // Past the landscape edge is still off the page.
  assert.deepEqual(xs(openChart(portraitChart([20, 2000]))), [20, 820]);
});

test("opening a chart cleans up box counts and fits them", () => {
  const c = newChart();
  const lane = c.lanes[0].id;
  c.boxes = [
    { id: "b1", lane, x: 20, y: 10, w: 160, h: 30, text: "", color: "#fff", count: 12.9 },
    { id: "b2", lane, x: 220, y: 10, w: 160, h: 70, text: "", color: "#fff", count: -1 },
    { id: "b3", lane, x: 420, y: 10, w: 160, h: 70, text: "", color: "#fff", count: 999 },
  ];
  const [b1, b2, b3] = openChart(c).boxes;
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

test("opening a chart keeps fields it doesn't know on every part of a chart", () => {
  const glow = { glow: true };
  const badges = [{ type: "cost", text: "1", ...glow }];
  const c = openChart({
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
  const c = openChart({ ...newChart(), sidebar: { sections: [{ id: "s1", name: "Gear", items }] } });
  assert.deepEqual(c.sidebar.sections[0].items.map((i) => i.color), [undefined, "#fecaca"]);
});

test("charts default to landscape printing; unknown orientations fall back to it", () => {
  assert.equal(newChart().orientation, "landscape");
  assert.equal(openChart({}).orientation, "landscape");
  assert.equal(openChart({ orientation: "sideways" }).orientation, "landscape");
  assert.equal(openChart({ orientation: "portrait" }).orientation, "portrait");
});

test("opening a chart survives parts that are nothing like a chart", () => {
  for (const data of [[], "x", 3, { character: 1, lanes: [null], boxes: [null, {}], edges: [null, {}], sidebar: "x", groups: {} }]) {
    const c = openChart(data);
    assert.equal(c.lanes.length, 5);
    assert.deepEqual([c.edges, c.sidebar, c.groups], [[], null, []]);
  }
});

// ---- what was wrong ---------------------------------------------------------

test("a chart as the app writes it needs no repairs", () => {
  const examples = new URL("../../app/static/examples/", import.meta.url);
  for (const data of [newChart(), fixture(), readData("./fixtures/tall-landscape.json"),
    ...readdirSync(examples).map((name) => readData(new URL(name, examples)))]) {
    const { chart, problems, repairs } = readChart(data);
    assert.deepEqual([problems, repairs], [[], []]);
    assert.deepEqual(readChart(chart), { chart, problems: [], repairs: [] }, "and reading it again changes nothing");
  }
});

test("leaving out something optional isn't worth mentioning", () => {
  const data = fixture();
  delete data.sidebar;
  delete data.groups;
  delete data.orientation;
  for (const thing of [...data.lanes, ...data.boxes]) delete thing.badges;
  for (const box of data.boxes) delete box.shape;
  for (const edge of data.edges) delete edge.label;
  assert.deepEqual(readChart(data).repairs, []);
});

// Each edit to the fixture, and the repair that's reported for it. Nothing else in the
// chart may be lost.
const REPAIRS = [
  ["an unknown shape", (d) => { d.boxes[0].shape = "blob"; }, 'box 1 (b1) had an unknown shape, "blob", so it\'s now a rectangle'],
  ["too many tick circles", (d) => { d.boxes[0].h = 200; d.boxes[0].count = 50; }, "box 1 (b1) had 50 tick circles, so it now has 20"],
  ["a box too short for its circles", (d) => { Object.assign(d.boxes[0], { shape: "rect", h: 30, count: 3 }); }, "box 1 (b1) was too short for its tick circles, so it's now taller"],
  ["a badge of an unknown type", (d) => { d.lanes[1].badges = [{ type: "zap", text: "x" }]; }, 'lane 2 (l2) had a badge of an unknown type, "zap", which was left out'],
  ["a badge with no text", (d) => { d.lanes[1].badges = [{ type: "cost", text: " " }]; }, "lane 2 (l2) had a cost badge with no text, which was left out"],
  ["badges that aren't a list", (d) => { d.lanes[1].badges = "LR"; }, "lane 2 (l2)'s badges were unreadable, so they were left out"],
  ["a badge's color", (d) => { d.lanes[1].badges = [{ type: "cost", text: "1", color: "red" }]; }, 'lane 2 (l2)\'s badge "1" had a color that isn\'t valid, "red", so it has the usual one'],
  ["a box past the page edge", (d) => { d.boxes[1].x = 3000; }, "box 2 (b2) was past the page edge, so it's been moved in"],
  ["a box wider than the page", (d) => { d.boxes[1].w = 3000; }, "box 2 (b2) was too wide for the page, so it's now narrower"],
  ["an arrow without an id", (d) => { delete d.edges[0].id; }, "an arrow had no id, so it's now e1"],
  ["arrows sharing an id", (d) => { d.edges.push({ ...d.edges[0], from: d.edges[0].to, to: d.edges[0].from }); }, 'more than one arrow had the id "e1", so one is now e2'],
  ["a tracker column without sections", (d) => { d.sidebar = {}; }, "its tracker column had no sections, so it's empty"],
  ["a tracker section without a name", (d) => { delete d.sidebar.sections[0].name; }, 'tracker section 1 (s1) had no name, so it\'s now "Section"'],
  ["a tracker section without an id", (d) => { delete d.sidebar.sections[0].id; }, /^a tracker section had no id, so it's now s\d+$/],
  ["a tracker item without an id", (d) => { delete d.sidebar.sections[0].items[0].id; }, /^a tracker item had no id, so it's now t\d+$/],
  ["a tracker item without text", (d) => { d.sidebar.sections[0].items[0].text = 5; }, "tracker section 1 (s1)'s item 1 (t1) had no text, so it's blank"],
  ["a group without an id", (d) => { delete d.groups[0].id; }, "a group had no id, so it's now g1"],
  ["a group listing a missing box", (d) => { d.groups[0].boxes.push("b9"); }, 'group 1 (g1) listed box "b9", which doesn\'t exist, so that was left out'],
  ["a group with no boxes", (d) => { d.groups.push({ id: "g7", boxes: ["b9"] }); }, "group 2 (g7) had no boxes that exist, so it was left out"],
  ["a group's style", (d) => { d.groups[0].style = "zigzag"; }, 'group 1 (g1) had an unknown style, "zigzag", so it\'s now a bracket'],
  ["notes that are a list", (d) => { d.character.notes = ["Rage first", "Save Ki"]; }, 'the character had notes that aren\'t text, ["Rage first","Save Ki"], so it now has "Rage first\\nSave Ki"'],
  ["notes that can't be text", (d) => { d.character.notes = { a: 1 }; }, 'the character had notes that aren\'t text, {"a":1}, so it has none'],
  ["a character's name", (d) => { d.character.name = 5; }, 'the character had a name that isn\'t text, 5, so it now has "5"'],
  ["a character's class", (d) => { d.character.class = ["Monk", "Rogue"]; }, 'the character had a class that isn\'t text, ["Monk","Rogue"], so it now has "Monk, Rogue"'],
  ["a character's level", (d) => { d.character.level = {}; }, "the character had a level that isn't a whole number or text, {}, so it has none"],
  ["a weapon's notes", (d) => { d.character.weapons[0].notes = 12; }, 'weapon 1 had notes that aren\'t text, 12, so it now has "12"'],
  ["an ability score", (d) => { d.character.abilities[0].score = "high"; }, 'ability 1 had a score that isn\'t a number, "high", so it\'s now 10'],
  ["a box off the left and top", (d) => { Object.assign(d.boxes[0], { x: -500, y: -300 }); }, "box 1 (b1) was off the page, so it's been moved in"],
  ["a box that's too small", (d) => { Object.assign(d.boxes[1], { w: 5, h: 5 }); }, "box 2 (b2) was too small, so it's now bigger"],
  ["a box's color", (d) => { d.boxes[0].color = "yellow"; }, 'box 1 (b1) had a color that isn\'t valid, "yellow", so it has its lane\'s'],
  ["a lane's color", (d) => { d.lanes[0].color = "green"; }, 'lane 1 (l1) had a color that isn\'t valid, "green", so it has the usual one'],
  ["an arrow's label", (d) => { d.edges[0].label = {}; }, "arrow 1 (e1) had a label that isn't text, {}, so it has none"],
  ["an arrow from a box to itself", (d) => { d.edges.push({ id: "e2", from: { box: "b1", side: "top" }, to: { box: "b1", side: "left" } }); }, "arrow 2 (e2) joined a box to itself, so it was left out"],
  ["a second arrow in the same place", (d) => { d.edges.push({ ...d.edges[0], id: "e2", label: "no" }); }, 'arrow 2 (e2), labeled "no", joined the same sides of the same boxes as another, so it was left out'],
  ["an orientation", (d) => { d.orientation = "sideways"; }, 'its orientation was "sideways", so it\'s now landscape'],
];

for (const [label, edit, expected] of REPAIRS) {
  test(`repairs and reports ${label}`, () => {
    const data = fixture();
    edit(data);
    const { chart, problems, repairs } = readChart(data);
    assert.deepEqual(problems, []);
    assert.equal(repairs.length, 1, repairs.join("; "));
    if (expected instanceof RegExp) assert.match(repairs[0], expected);
    else assert.equal(repairs[0], expected);
    const before = readChart(fixture()).chart;
    assert.equal(chart.boxes.length, before.boxes.length);
    assert.ok(chart.edges.length >= before.edges.length);
    assert.equal(chart.groups.length, before.groups.length);
    if (label !== "a tracker column without sections") {
      assert.deepEqual(chart.sidebar.sections.map((s) => s.items.length), before.sidebar.sections.map((s) => s.items.length));
    }
    assert.deepEqual(readChart(chart).repairs, [], "a repaired chart needs no more repairs");
  });
}

// Every [parent, key] in some data.
function* places(value) {
  if (value === null || typeof value !== "object") return;
  for (const key of Object.keys(value)) {
    yield [value, key];
    yield* places(value[key]);
  }
}

// Where `from` has something that `to` doesn't. Null counts as left out.
function lost(from, to, path = "chart") {
  if (from === null || from === to) return [];
  if (typeof from !== "object") return [path];
  if (to === null || typeof to !== "object" || Array.isArray(from) !== Array.isArray(to)) return [path];
  return Object.keys(from).flatMap((key) => lost(from[key], to[key], `${path}.${key}`));
}

test("nothing in a chart is changed without saying so", () => {
  const count = [...places(fixture())].length;
  assert.ok(count > 50);
  for (const junk of [null, 7, -1, 2.5, "odd", "", true, [], {}, [null]]) {
    for (let i = 0; i < count; i++) {
      const data = fixture();
      const [parent, key] = [...places(data)][i];
      parent[key] = junk;
      const { chart, problems, repairs } = readChart(data);
      if (problems.length || repairs.length) continue;
      assert.deepEqual(lost(data, chart), [], `${key} = ${JSON.stringify(junk)}`);
    }
  }
});

// What a value breaks in the schema, for the keywords it uses. Ids are only checked
// to be text: import takes any that are unique, but the schema asks for the app's style.
const schema = JSON.parse(readFileSync(new URL("../../app/static/schema/chart-v2.json", import.meta.url), "utf8"));
const isType = (v, type) => ({
  null: v === null, array: Array.isArray(v), object: v !== null && typeof v === "object" && !Array.isArray(v),
  integer: Number.isInteger(v), number: Number.isFinite(v), string: typeof v === "string",
})[type];
const KEYWORDS = {
  $ref: (v, ref, path) => broken(v, schema.$defs[ref.replace("#/$defs/", "")], path),
  type: (v, types, path) => ([types].flat().some((type) => isType(v, type)) ? [] : [`${path} isn't ${types}`]),
  const: (v, value, path) => (v === value ? [] : [`${path} isn't ${value}`]),
  enum: (v, values, path) => (values.includes(v) ? [] : [`${path} isn't listed`]),
  pattern: (v, pattern, path) => (typeof v !== "string" || path.endsWith(".id") || new RegExp(pattern).test(v) ? [] : [`${path} has the wrong form`]),
  minimum: (v, min, path) => (v < min ? [`${path} is under ${min}`] : []),
  maximum: (v, max, path) => (v > max ? [`${path} is over ${max}`] : []),
  minItems: (v, min, path) => (v?.length < min ? [`${path} is too short`] : []),
  uniqueItems: (v, _, path) => (Array.isArray(v) && new Set(v).size < v.length ? [`${path} has repeats`] : []),
  required: (v, keys, path) => keys.filter((key) => v?.[key] === undefined).map((key) => `${path}.${key} is missing`),
  properties: (v, props, path) => Object.keys(props).filter((key) => v?.[key] !== undefined).flatMap((key) => broken(v[key], props[key], `${path}.${key}`)),
  items: (v, rule, path) => (Array.isArray(v) ? v.flatMap((item, i) => broken(item, rule, `${path}[${i}]`)) : []),
  oneOf: (v, rules, path) => (rules.some((rule) => !broken(v, rule, path).length) ? [] : [`${path} fits nothing allowed`]),
  description: () => [],
};
const broken = (v, rules, path) => Object.entries(rules).flatMap(([keyword, rule]) => KEYWORDS[keyword](v, rule, path));

// Throws unless the app can lay out, route, and print the chart, and fill its palette.
function use(chart) {
  const layout = layoutChart(chart);
  assert.ok(printPages(layout).length);
  for (const edge of chart.edges) assert.ok(edgePoints(layout.boxes, edge).length);
  paletteGroups(chart.character);
  for (const list of [chart.lanes, chart.boxes, chart.edges]) assert.equal(new Set(list.map((t) => t.id)).size, list.length);
}

test("whatever the data, the chart can be used and fits the schema", () => {
  const count = [...places(fixture())].length;
  for (const junk of [undefined, null, 7, -1, 2.5, "odd", "", true, [], {}, [null], ["a", 2], [{}], "b1", "l1"]) {
    for (let i = 0; i < count; i++) {
      const data = fixture();
      const [parent, key] = [...places(data)][i];
      parent[key] = junk;
      const { chart } = readChart(data);
      const what = `${key} = ${JSON.stringify(junk)}`;
      assert.doesNotThrow(() => use(chart), what);
      assert.deepEqual(broken(chart, schema.$defs.chart, "chart"), [], what);
      assert.deepEqual(readChart(chart), { chart, problems: [], repairs: [] }, `${what}: reading it again changes nothing`);
    }
  }
});

test("opening a stored chart fills in what import would refuse, rather than leaving it out", () => {
  const data = fixture();
  data.edges[0].from.side = "middle";
  data.character.weapons[0].name = 5;
  delete data.boxes[0].x;
  data.boxes[1].text = 7;
  assert.equal(readChart(data).problems.length, 4);
  const c = openChart(data);
  assert.deepEqual(c.edges[0].from, { box: "b1", side: "right" });
  assert.equal(c.character.weapons[0].name, "5");
  assert.equal(c.boxes[0].x, 20);
  assert.equal(c.boxes[1].text, "7");
  assert.equal(data.edges[0].from.side, "middle", "the data itself isn't changed");
});

test("only a higher version is newer", () => {
  assert.equal(isNewerVersion(CHART_VERSION + 1), true);
  for (const version of [CHART_VERSION, 1, undefined, null, "x"]) assert.equal(isNewerVersion(version), false);
});
