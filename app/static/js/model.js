import { COLORS } from "./colors.js";
import { BOX_MAX_RIGHT, BOX_MIN_X, BOX_MIN_Y, boxMaxRight, orientation } from "./layout.js";
import { normalizeBadges } from "./badges.js";
import { forgetBox, normalizeGroups } from "./groups.js";
import { isShape, minSize } from "./shapes.js";
import { disableSidebar, enableSidebar, normalizeSidebar } from "./sidebar.js";
import { clampCount, fitHeight, heightForCount } from "./ticks.js";

// Pure chart-state operations. Functions mutate the chart passed in and return
// what they created, so the editor can keep a single mutable state object.

export { COLORS } from "./colors.js";

export const CATEGORY_COLORS = {
  weapon: "#fecaca",
  spell: "#bfdbfe",
  feature: "#bbf7d0",
  decision: "#fde68a",
  action: "#e5e7eb",
};

const DEFAULT_LANES = [
  { name: "Start of turn", color: "#bbf7d0" },
  { name: "Attack", color: "#fecaca" },
  { name: "Bonus Actions", color: "#bfdbfe" },
  { name: "Reactions", color: "#fde68a" },
  { name: "Other Actions", color: "#99f6e4" },
];
const NEW_LANE = { name: "New lane", color: "#e5e7eb" };

export function defaultLanes() {
  return DEFAULT_LANES.map((lane, i) => ({ id: `l${i + 1}`, ...lane }));
}

export const BOX_W = 160;
export const BOX_H = 70;
export const GRID = 10;

export function defaultCharacter() {
  return {
    name: "",
    class: "",
    level: 1,
    abilities: ["STR", "DEX", "CON", "INT", "WIS", "CHA"].map((name) => ({ name, score: 10 })),
    weapons: [],
    spells: [],
    features: [],
    notes: "",
  };
}

// The format of a chart's data. See transfer.js before changing it: exported
// files must keep importing, and stored charts would need upgrading too.
export const CHART_VERSION = 2;
export const isNewerVersion = (version) => version > CHART_VERSION;

export function newChart(character = defaultCharacter()) {
  return { version: CHART_VERSION, character, lanes: defaultLanes(), boxes: [], edges: [], sidebar: null, groups: [], orientation: "landscape" };
}

// A chart that's already stored (or shipped as an example), ready to use. Throws an
// Error that can be shown to the player when only newer code can read it: a tab left
// open since before an update would drop what it doesn't know, then save the rest.
export function openChart(data) {
  if (isNewerVersion(data?.version)) {
    throw new Error("This chart was saved by a newer version of Character Flow. Reload this page, then open the chart again.");
  }
  return normalizeChart(data);
}

// Fill in anything missing from older or hand-edited data. Fields this code doesn't
// know are kept, on every part of the chart: a later release may have added them.
export function normalizeChart(data) {
  const chart = { ...newChart(), ...(data || {}) };
  chart.character = { ...defaultCharacter(), ...(chart.character || {}) };
  for (const key of ["abilities", "weapons", "spells", "features"]) {
    if (!Array.isArray(chart.character[key])) chart.character[key] = [];
  }
  chart.orientation = orientation(chart);
  if (!Array.isArray(chart.lanes) || !chart.lanes.length) chart.lanes = defaultLanes();
  chart.lanes = chart.lanes.map((l) => ({ ...l, badges: normalizeBadges(l.badges) }));
  chart.sidebar = normalizeSidebar(chart.sidebar);
  const laneIds = new Set(chart.lanes.map((l) => l.id));
  chart.boxes = (Array.isArray(chart.boxes) ? chart.boxes : []).map((b) => {
    const box = laneIds.has(b.lane) ? { ...b } : { ...b, lane: chart.lanes[0].id };
    if (!isShape(box.shape)) box.shape = "rect";
    box.badges = normalizeBadges(box.badges);
    const count = clampCount(box.count);
    if (count) {
      box.count = count;
      box.h = Math.max(box.h, tickMinHeight(box));
    } else {
      delete box.count;
    }
    return box;
  });
  pullOntoPage(chart);
  const ids = new Set(chart.boxes.map((b) => b.id));
  chart.groups = normalizeGroups(chart.groups, ids);
  chart.edges = (Array.isArray(chart.edges) ? chart.edges : []).filter(
    (e) => e && e.from && e.to && ids.has(e.from.box) && ids.has(e.to.box),
  );
  return chart;
}

export function abilityModifier(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 0;
  return Math.floor((n - 10) / 2);
}

export function formatModifier(mod) {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

export function snap(n, grid = GRID) {
  return Math.round(n / grid) * grid;
}

export function nextId(prefix, items) {
  let max = 0;
  for (const item of items) {
    const m = new RegExp(`^${prefix}(\\d+)$`).exec(item.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

// Keep a box of width w between the lane headers and the page's right edge.
export const clampX = (x, w = BOX_W, maxRight = BOX_MAX_RIGHT) => Math.max(BOX_MIN_X, Math.min(snap(x), maxRight - w));

// Pull boxes past the page's right edge back onto the page, narrowing any
// that are too wide to fit. Other boxes are left where they are. A portrait
// chart whose boxes don't fit the portrait edge is pulled only to the wide one.
export function pullOntoPage(chart) {
  const maxRight = boxMaxRight(chart);
  for (const box of chart.boxes) {
    if (box.x + box.w > maxRight) {
      box.w = Math.min(box.w, maxRight - BOX_MIN_X);
      box.x = clampX(box.x, box.w, maxRight);
    }
  }
}

// Turn the tracker column on or off. Turning it on narrows the lanes.
export function setSidebar(chart, on) {
  if (on) {
    enableSidebar(chart);
    pullOntoPage(chart);
  } else {
    disableSidebar(chart);
  }
}
const clampY = (y) => Math.max(BOX_MIN_Y, snap(y));

// Default size of a new box with this shape.
export function shapeSize(shape) {
  const min = minSize(shape);
  return { w: Math.max(BOX_W, min?.w || 0), h: Math.max(BOX_H, min?.h || 0) };
}

// `y` is relative to the top of `lane`.
export function addBox(chart, { lane = chart.lanes[0]?.id, x = BOX_MIN_X, y = BOX_MIN_Y, shape = "rect", w, h, text = "", color = COLORS[0].value } = {}) {
  if (!isShape(shape)) shape = "rect";
  const size = shapeSize(shape);
  w = w ?? size.w;
  h = h ?? size.h;
  const box = { id: nextId("b", chart.boxes), lane, x: clampX(x, w, boxMaxRight(chart)), y: clampY(y), w, h, text, color, shape, badges: [] };
  chart.boxes.push(box);
  return box;
}

export function getBox(chart, id) {
  return chart.boxes.find((b) => b.id === id) || null;
}

export function updateBox(chart, id, patch) {
  const box = getBox(chart, id);
  if (box) Object.assign(box, patch);
  return box;
}

export function moveBox(chart, id, lane, x, y) {
  const box = getBox(chart, id);
  return box && updateBox(chart, id, { lane, x: clampX(x, box.w, boxMaxRight(chart)), y: clampY(y) });
}

// Shift boxes by (dx, dy) within their lanes, as one unit: the step shrinks
// so none passes the lane's top or the page's edges, keeping their spacing.
export function nudgeBoxes(chart, ids, dx, dy) {
  const boxes = ids.map((id) => getBox(chart, id)).filter(Boolean);
  if (!boxes.length) return [];
  const maxRight = boxMaxRight(chart);
  dx = Math.max(dx, ...boxes.map((b) => BOX_MIN_X - b.x));
  dx = Math.min(dx, ...boxes.map((b) => maxRight - b.w - b.x));
  dy = Math.max(dy, ...boxes.map((b) => BOX_MIN_Y - b.y));
  for (const b of boxes) {
    b.x += dx;
    b.y += dy;
  }
  return boxes;
}

export const MIN_W = 60;
export const MIN_H = 30;

// A box with tick circles keeps at least one line of text above them.
const TEXT_LINE = 18;
const tickMinHeight = (box, w = box.w) =>
  box.count ? fitHeight({ ...box, w }, TEXT_LINE, { minH: MIN_H, grid: GRID }) : MIN_H;

// The size a box gets when asked to be w by h, or null if there's no such box. Width
// stops at the page's right edge; height stays tall enough for the box's tick circles.
export function fitSize(chart, id, w, h) {
  const box = getBox(chart, id);
  if (!box) return null;
  const maxW = Math.max(MIN_W, boxMaxRight(chart) - box.x);
  const nw = Math.min(maxW, Math.max(MIN_W, snap(w)));
  return { w: nw, h: Math.max(MIN_H, snap(h), tickMinHeight(box, nw)) };
}

export const resizeBox = (chart, id, w, h) => updateBox(chart, id, fitSize(chart, id, w, h));

// Set a box's tick circles (0 removes them). The box grows or shrinks so its
// text keeps the room it had without circles.
export function setBoxCount(chart, id, count) {
  const box = getBox(chart, id);
  if (!box) return null;
  const n = clampCount(count);
  const old = box.count || 0;
  if (n === old) return box;
  const minH = Math.max(MIN_H, minSize(box.shape)?.h || 0);
  box.h = heightForCount(box, n, { minH, grid: GRID });
  if (n) box.count = n;
  else delete box.count;
  return box;
}

// Changing shape grows the box to the shape's minimum size, never shrinks it.
export function setShape(chart, id, shape) {
  const box = getBox(chart, id);
  if (!box || !isShape(shape)) return null;
  box.shape = shape;
  const min = minSize(shape);
  if (min || box.count) resizeBox(chart, id, Math.max(box.w, min?.w || 0), Math.max(box.h, min?.h || 0));
  return box;
}

export function deleteBox(chart, id) {
  chart.boxes = chart.boxes.filter((b) => b.id !== id);
  chart.edges = chart.edges.filter((e) => e.from.box !== id && e.to.box !== id);
  forgetBox(chart, id);
}

export function bringToFront(chart, id) {
  const i = chart.boxes.findIndex((b) => b.id === id);
  if (i >= 0 && i < chart.boxes.length - 1) chart.boxes.push(...chart.boxes.splice(i, 1));
}

// Returns the new edge, or null for self-loops and exact duplicates.
export function addEdge(chart, from, to, label = "") {
  if (from.box === to.box) return null;
  if (!getBox(chart, from.box) || !getBox(chart, to.box)) return null;
  const dup = chart.edges.some(
    (e) => e.from.box === from.box && e.from.side === from.side && e.to.box === to.box && e.to.side === to.side,
  );
  if (dup) return null;
  const edge = { id: nextId("e", chart.edges), from: { ...from }, to: { ...to }, label };
  chart.edges.push(edge);
  return edge;
}

export function updateEdge(chart, id, patch) {
  const edge = chart.edges.find((e) => e.id === id);
  if (edge) Object.assign(edge, patch);
  return edge || null;
}

export function deleteEdge(chart, id) {
  chart.edges = chart.edges.filter((e) => e.id !== id);
}

// ---- lanes ----------------------------------------------------------------

export function getLane(chart, id) {
  return chart.lanes.find((l) => l.id === id) || null;
}

export function addLane(chart, afterId = null, { name = NEW_LANE.name, color = NEW_LANE.color } = {}) {
  const lane = { id: nextId("l", chart.lanes), name, color };
  const i = chart.lanes.findIndex((l) => l.id === afterId);
  chart.lanes.splice(i < 0 ? chart.lanes.length : i + 1, 0, lane);
  return lane;
}

export function updateLane(chart, id, patch) {
  const lane = getLane(chart, id);
  if (lane) Object.assign(lane, patch);
  return lane;
}

// Move a lane up (-1) or down (+1). Returns whether it moved.
export function moveLane(chart, id, delta) {
  const i = chart.lanes.findIndex((l) => l.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= chart.lanes.length) return false;
  [chart.lanes[i], chart.lanes[j]] = [chart.lanes[j], chart.lanes[i]];
  return true;
}

export function boxesInLane(chart, id) {
  return chart.boxes.filter((b) => b.lane === id);
}

// Deletes the lane with its boxes and their arrows. The last lane can't be deleted.
export function deleteLane(chart, id) {
  if (chart.lanes.length <= 1 || !getLane(chart, id)) return false;
  for (const box of boxesInLane(chart, id)) deleteBox(chart, box.id);
  chart.lanes = chart.lanes.filter((l) => l.id !== id);
  return true;
}

const cardText = (item) => (item.notes ? `${item.name}\n${item.notes}` : item.name);

// Sidebar palette groups derived from the questionnaire answers.
export function paletteGroups(character) {
  const fromList = (items, category) =>
    (items || [])
      .filter((i) => i && i.name && i.name.trim())
      .map((i) => ({ label: i.name, text: cardText(i), color: CATEGORY_COLORS[category] }));
  return [
    {
      title: "Flow",
      items: [
        { label: "Decision?", text: "?", color: CATEGORY_COLORS.decision, shape: "diamond" },
        // No color: takes the color of the lane it lands in.
        { label: "Blank box", text: "", color: null },
      ],
    },
    { title: "Weapons", items: fromList(character.weapons, "weapon") },
    { title: "Spells", items: fromList(character.spells, "spell") },
    { title: "Features", items: fromList(character.features, "feature") },
  ].filter((g) => g.items.length);
}
