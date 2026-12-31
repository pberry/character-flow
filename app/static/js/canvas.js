// SVG swim-lane flowchart rendering and pointer interactions.

import { h, s } from "./dom.js";
import {
  SIDES, anchor, boxAt, edgePoints, isCovered, nearestSide, pathD,
  polylineMidpoint, routePoints, suggestEdges,
} from "./geometry.js";
import { HEADER_BADGES, HEADER_W, boxMaxRight, layoutBounds, layoutChart, laneAt, printPages } from "./layout.js";
import * as M from "./model.js";
import { BADGE_FONT, LINE_H, badgePathD, badgeType, badgedArea, layoutBadges } from "./badges.js";
import { shapePathD, textArea } from "./shapes.js";
import { TICK_R, layoutTicks } from "./ticks.js";
import * as T from "./sidebar.js";
import * as G from "./groups.js";

const DOUBLE_CLICK_MS = 400;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const GRID_PX = 20;
const ADD_LANE_H = 36;

// Asked when something is double-clicked to rename it.
const NAME_PROMPTS = {
  lane: "Lane name:",
  section: "Section name:",
  group: "Group label (e.g. While attuned). Leave empty for none:",
  edge: "Arrow label (e.g. yes / no). Leave empty for none:",
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function arrowMarker(id, color) {
  return s(
    "marker",
    { id, viewBox: "0 0 10 10", refX: 10, refY: 5, markerWidth: 11, markerHeight: 11, markerUnits: "userSpaceOnUse", orient: "auto" },
    s("path", { d: "M0 0 L10 5 L0 10 z", fill: color }),
  );
}

// Each SVG gets its own marker ids so the editor and print copies don't collide.
export function createSvg(prefix) {
  return s(
    "svg",
    { class: "chart-svg" },
    s(
      "defs",
      {},
      arrowMarker(`${prefix}-arrow`, "#374151"),
      arrowMarker(`${prefix}-arrow-sel`, "#2563eb"),
      arrowMarker(`${prefix}-arrow-ghost`, "#9ca3af"),
    ),
  );
}

function boxText(text) {
  const [first, ...rest] = (text || "").split("\n");
  return h(
    "div",
    { class: "box-text" },
    h("div", { class: "box-inner" }, first ? h("strong", {}, first) : null, rest.length ? `\n${rest.join("\n")}` : null),
  );
}

// `selection` highlights the selected badge when it belongs to `box`.
function drawBadges(box, opts, selection) {
  const sel = selection?.type === "badge" && selection.owner === box.id ? selection.index : -1;
  return layoutBadges(box, opts).map((b) => {
    const type = badgeType(b.type);
    return s(
      "g",
      { class: `badge badge-${b.type}${b.index === sel ? " selected" : ""}`, "data-badge": b.index, transform: `translate(${b.x} ${b.y})` },
      s("title", {}, `${type.name}: ${b.text}`),
      s("path", { class: "badge-shape", d: badgePathD(b.type, b.w, b.h), fill: b.fill, stroke: type.stroke }),
      s("text", { class: "badge-text", "font-size": BADGE_FONT, "text-anchor": "middle", "dominant-baseline": "central" },
        b.lines.map((line, i) => s("tspan", { x: 0, y: b.textY + (i - (b.lines.length - 1) / 2) * LINE_H }, line))),
    );
  });
}

function drawLanes(layout, { selection, dropLane, interactive }) {
  const g = s("g", { class: "lanes" });
  const left = layout.lanesLeft;
  const right = layout.left + layout.width;
  layout.lanes.forEach((lane, i) => {
    const selected = selection?.type === "lane" && selection.id === lane.id;
    const lg = s("g", { class: `lane${selected ? " selected" : ""}${dropLane === lane.id ? " drop-target" : ""}` });
    lg.append(s("rect", { class: "lane-band", x: left, y: lane.top, width: right - left, height: lane.height }));
    const header = s("g", { class: "lane-header", "data-lane": lane.id });
    const { x: hx, y: hy, w: hw, h: hh } = lane.header;
    // Lane headers are flags: the start of each swim lane.
    const ta = textArea("flag", hw, hh);
    header.append(
      s("path", { class: "lane-header-rect", d: shapePathD("flag", hw, hh), transform: `translate(${hx} ${hy})`, fill: lane.color }),
      s("foreignObject", { x: hx + ta.x, y: hy + ta.y, width: ta.w, height: ta.h }, h("div", { class: "lane-name" }, lane.name)),
      s("g", { transform: `translate(${hx} ${hy})` }, ...drawBadges({ ...lane.header, id: lane.id }, HEADER_BADGES, selection)),
    );
    if (interactive) header.append(s("title", {}, "Click to edit this lane"));
    lg.append(header);
    if (i < layout.lanes.length - 1) {
      const y = lane.top + lane.height;
      lg.append(s("line", { class: "lane-divider", x1: left, y1: y, x2: right, y2: y }));
    }
    g.append(lg);
  });
  if (interactive) {
    // Page edges: boxes can't go past the right one; lanes reaching below the
    // bottom one make the printout shrink to fit. Badges may stick out past the
    // right edge, which widens the layout but not the page.
    // The character's notes print under the chart, so with notes the page ends higher.
    const x = layout.contentW;
    const pageH = layout.pageH;
    g.append(s("line", { class: "page-edge", x1: x, y1: 0, x2: x, y2: Math.max(layout.height, pageH) }));
    if (layout.wide) {
      // Boxes past the portrait edge are why this chart prints smaller, so show
      // where they'd have to end.
      const px = layout.portraitMaxRight, n = layout.pastPortraitEdge;
      const why = n ? `${n} box${n === 1 ? "" : "es"} past it, so this prints smaller` : "every box fits";
      g.append(
        s("line", { class: "portrait-edge", x1: px, y1: -14, x2: px, y2: Math.max(layout.height, pageH) }),
        s("text", { class: "portrait-edge-label", x: px - 6, y: -5, "text-anchor": "end" }, `Portrait page edge: ${why}`),
      );
    }
    // Too tall to print readably on one page: it splits between lanes, so mark
    // where each page ends in place of the page-bottom line.
    const pages = printPages(layout);
    if (pages.length > 1) {
      pages.slice(0, -1).forEach((page, i) => {
        g.append(
          s("line", { class: "page-break", x1: layout.left, y1: page.bottom, x2: x, y2: page.bottom }),
          s("text", { class: "page-break-label", x: x - 6, y: page.bottom - 6, "text-anchor": "end" },
            `End of printed page ${i + 1} of ${pages.length}`),
        );
      });
    } else {
      const over = layout.height > pageH;
      const label = over ? "Bottom of the printed page — the chart will print smaller" : "Bottom of the printed page";
      g.append(
        s("line", { class: `page-bottom${over ? " over" : ""}`, x1: layout.left, y1: pageH, x2: x, y2: pageH }),
        s("text", { class: `page-bottom-label${over ? " over" : ""}`, x: x - 6, y: pageH - 6, "text-anchor": "end" },
          layout.notes ? `${label} (notes print below)` : label),
      );
    }
    const y = layout.lanesHeight + 10;
    g.append(
      s(
        "g",
        { class: "add-lane", "data-add-lane": "1" },
        s("rect", { x: left + 10, y, width: HEADER_W - 30, height: ADD_LANE_H - 10, rx: 6 }),
        s("text", { x: left + 10 + (HEADER_W - 30) / 2, y: y + (ADD_LANE_H - 10) / 2, "text-anchor": "middle", "dominant-baseline": "central" }, "+ Add lane"),
      ),
    );
  }
  return g;
}

// Brackets and outlines around groups of boxes, drawn under arrows and boxes.
function drawGroups(chart, boxes, { selection, interactive }) {
  const g = s("g", { class: "groups" });
  for (const group of chart.groups || []) {
    const rect = G.groupRect(group, boxes);
    if (!rect) continue;
    const selected = selection?.type === "group" && selection.id === group.id;
    const d = G.groupPathD(group.style, rect);
    g.append(
      s(
        "g",
        { class: `group group-${group.style}${selected ? " selected" : ""}`, "data-group": group.id },
        interactive ? s("title", {}, "Click to edit this group") : null,
        interactive ? s("path", { class: "group-hit", d }) : null,
        s("path", { class: "group-line", d }),
        group.label
          // Centered on the top edge, clear of the badges on member boxes' corners.
          ? s("text", { class: "group-label", x: rect.x + rect.w / 2, y: rect.y, "text-anchor": "middle", "dominant-baseline": "central" }, group.label)
          : null,
      ),
    );
  }
  return g;
}

// The tracker column: section headings over auto-stacked items.
function drawSidebar(layout, { selection, interactive }) {
  const side = layout.sidebar;
  const g = s("g", { class: "sidebar" });
  if (layout.left === layout.lanesLeft) return g; // no column
  const height = Math.max(layout.height, side.height);
  const isSel = (type, id) => selection?.type === type && selection.id === id;
  g.append(
    s("rect", { class: `side-band${isSel("sidebar", "sidebar") ? " selected" : ""}`, x: side.x, y: 0, width: side.w, height, "data-sidebar": "1" }),
    s("line", { class: "side-divider", x1: layout.lanesLeft, y1: 0, x2: layout.lanesLeft, y2: height }),
  );
  for (const sec of side.sections) {
    g.append(
      s(
        "g",
        { class: `tracker-section${isSel("section", sec.id) ? " selected" : ""}`, "data-section": sec.id },
        interactive ? s("title", {}, "Click to edit this section") : null,
        s("rect", { class: "section-hit", x: sec.x, y: sec.y, width: sec.w, height: sec.h }),
        s("text", { class: "section-name", x: sec.x + 2, y: sec.y + sec.h / 2 + 2, "dominant-baseline": "central" }, sec.name),
        s("line", { class: "section-rule", x1: sec.x, y1: sec.y + sec.h - 3, x2: sec.x + sec.w, y2: sec.y + sec.h - 3 }),
      ),
    );
  }
  for (const item of side.items) {
    const ig = s("g", {
      class: `tracker-item${isSel("item", item.id) ? " selected" : ""}`,
      "data-item": item.id,
      transform: `translate(${item.x} ${item.y})`,
    });
    ig.append(
      s("rect", { class: "item-rect", width: item.w, height: item.h, rx: 6, fill: item.color || "#fff" }),
      s("foreignObject", { x: 0, y: 0, width: item.w, height: item.textH }, boxText(item.text)),
      ...item.ticks.map((t) => s("circle", { class: "tick", cx: t.x, cy: t.y, r: TICK_R })),
      ...drawBadges(item, T.ITEM_BADGES, selection),
    );
    g.append(ig);
  }
  return g;
}

// Draw the chart into group `g` using a precomputed layout (absolute boxes).
// Used both by the interactive canvas and print.
export function drawChart(g, chart, layout, opts = {}) {
  const { prefix = "c", selection = null, ghosts = [], connect = null, dropLane = null, interactive = false } = opts;
  const boxes = layout.boxes;
  const byId = new Map(boxes.map((b) => [b.id, b]));
  g.replaceChildren();

  const edgesG = s("g", { class: "edges" });
  const labelsG = s("g", { class: "edge-labels" });
  for (const edge of chart.edges) {
    const pts = edgePoints(boxes, edge);
    if (!pts) continue;
    const selected = selection?.type === "edge" && selection.id === edge.id;
    const d = pathD(pts);
    const eg = s("g", { class: `edge${selected ? " selected" : ""}`, "data-edge": edge.id });
    if (interactive) eg.append(s("path", { class: "edge-hit", d }));
    eg.append(s("path", { class: "edge-line", d, "marker-end": `url(#${prefix}-arrow${selected ? "-sel" : ""})` }));
    if (edge.label) {
      const m = polylineMidpoint(pts);
      labelsG.append(s("text", { class: "edge-label", x: m.x, y: m.y, "text-anchor": "middle", "dominant-baseline": "central" }, edge.label));
    }
    edgesG.append(eg);
  }

  const boxesG = s("g", { class: "boxes" });
  for (const box of boxes) {
    const selected = (selection?.type === "box" && selection.id === box.id)
      || (selection?.type === "boxes" && selection.ids.includes(box.id));
    const target = connect?.target === box.id;
    const bg = s("g", {
      class: `box${selected ? " selected" : ""}${target ? " drop-target" : ""}`,
      "data-box": box.id,
      transform: `translate(${box.x} ${box.y})`,
    });
    const d = shapePathD(box.shape, box.w, box.h);
    bg.append(d
      ? s("path", { class: "box-rect", d, fill: box.color })
      : s("rect", { class: "box-rect", width: box.w, height: box.h, rx: 6, fill: box.color }));
    const { ticks, text: ta } = layoutTicks(box);
    bg.append(s("foreignObject", { x: ta.x, y: ta.y, width: ta.w, height: ta.h }, boxText(box.text)));
    bg.append(...ticks.map((t) => s("circle", { class: "tick", cx: t.x, cy: t.y, r: TICK_R })));
    bg.append(...drawBadges(box, {}, selection));
    if (interactive) {
      const local = { x: 0, y: 0, w: box.w, h: box.h, shape: box.shape };
      for (const side of SIDES) {
        const a = anchor(local, side);
        bg.append(s("circle", { class: "anchor", cx: a.x, cy: a.y, r: 6, "data-anchor": side }));
      }
      if (selected && selection.type === "box") {
        bg.append(s("rect", { class: "resize-handle", x: box.w - 5, y: box.h - 5, width: 10, height: 10, "data-resize": "1" }));
      }
    }
    boxesG.append(bg);
  }

  const ghostsG = s("g", { class: "ghosts" });
  ghosts.forEach((ghost, i) => {
    const from = byId.get(ghost.from.box);
    const to = byId.get(ghost.to.box);
    const d = pathD(routePoints(anchor(from, ghost.from.side), ghost.from.side, anchor(to, ghost.to.side), ghost.to.side));
    ghostsG.append(
      s(
        "g",
        { class: "ghost", "data-ghost": i, "data-from": ghost.from.box, "data-to": ghost.to.box },
        s("title", {}, "Click to add this arrow"),
        s("path", { class: "ghost-hit", d }),
        s("path", { class: "ghost-line", d, "marker-end": `url(#${prefix}-arrow-ghost)` }),
      ),
    );
  });

  // Ghosts sit under boxes so they never steal clicks meant for a box; arrow
  // labels sit above boxes so short arrows don't hide them.
  g.append(
    drawSidebar(layout, { selection, interactive }),
    drawLanes(layout, { selection, dropLane, interactive }),
    drawGroups(chart, boxes, { selection, interactive }),
    edgesG, ghostsG, boxesG, labelsG,
  );

  if (connect) {
    const p1 = anchor(byId.get(connect.from.box), connect.from.side);
    let d;
    const targetBox = connect.target && byId.get(connect.target);
    if (targetBox) {
      const side = nearestSide(targetBox, connect.pt);
      d = pathD(routePoints(p1, connect.from.side, anchor(targetBox, side), side));
    } else {
      d = `M${p1.x} ${p1.y} L${connect.pt.x} ${connect.pt.y}`;
    }
    g.append(s("path", { class: "temp-line", d }));
  }
}

// Draws the session's chart, and turns what the pointer does into commands for the
// session. Asks the player whatever a command needs to know first.
export class Canvas {
  constructor(wrap, session, fields) {
    this.wrap = wrap;
    this.session = session;
    this.chart = session.chart;
    this.fields = fields; // Shared with the toolbar, so only one field is ever open.
    this.view = { x: HEADER_W + 20, y: 20, k: 1 };
    this.drag = null;
    this.lastDown = null;
    this.editing = null;
    this.ghosts = [];
    this.layout = layoutChart(this.chart);

    this.svg = createSvg("cv");
    this.svg.classList.add("interactive");
    this.viewport = s("g");
    this.svg.append(this.viewport);
    wrap.append(this.svg);

    this.svg.addEventListener("pointerdown", (e) => this.pointerDown(e));
    this.svg.addEventListener("pointermove", (e) => this.pointerMove(e));
    this.svg.addEventListener("pointerup", (e) => this.pointerUp(e));
    this.svg.addEventListener("pointercancel", () => this.pointerCancel());
    this.svg.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    wrap.addEventListener("dragover", (e) => e.preventDefault());
    wrap.addEventListener("drop", (e) => this.drop(e));

    this.render();
  }

  // ---- coordinates -------------------------------------------------------

  toWorld(clientX, clientY) {
    const r = this.svg.getBoundingClientRect();
    return { x: (clientX - r.left - this.view.x) / this.view.k, y: (clientY - r.top - this.view.y) / this.view.k };
  }

  visibleCenter() {
    const r = this.svg.getBoundingClientRect();
    return this.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }

  absBox(id) {
    return this.layout.boxes.find((b) => b.id === id) || null;
  }

  fitView() {
    const bb = layoutBounds(this.layout);
    bb.h += ADD_LANE_H;
    const r = this.svg.getBoundingClientRect();
    if (!r.width) return;
    const k = clamp(Math.min((r.width - 40) / bb.w, (r.height - 40) / bb.h), MIN_ZOOM, 1);
    // Keep the chart pinned to the top-left so lane headers stay in view.
    this.view = { k, x: 20 - bb.x * k, y: 20 - bb.y * k };
    this.render();
  }

  // ---- commands that ask first --------------------------------------------

  // Call after every update from the session.
  updated({ edited }) {
    // An edit in between two clicks means they aren't a double-click.
    if (edited) this.lastDown = null;
    this.render();
  }

  deleteSelection() {
    const { selection: sel } = this.session;
    if (sel?.type === "section") {
      const { name, items } = this.session.selected();
      const n = items.length;
      if (n && !window.confirm(`Delete section "${name}" and its ${n} item${n === 1 ? "" : "s"}?`)) return;
    } else if (sel?.type === "sidebar") {
      if (T.allItems(this.chart).length && !window.confirm("Remove the tracker column and everything in it?")) return;
    } else if (sel?.type === "lane") {
      if (this.chart.lanes.length <= 1) {
        window.alert("A chart needs at least one lane.");
        return;
      }
      const { name } = this.session.selected();
      const n = M.boxesInLane(this.chart, sel.id).length;
      if (!window.confirm(n ? `Delete lane "${name}" and its ${n} box${n === 1 ? "" : "es"}?` : `Delete lane "${name}"?`)) return;
    }
    this.session.deleteSelection();
  }

  rename(ref) {
    const name = this.session.nameOf(ref);
    if (name === null) return;
    const answer = window.prompt(NAME_PROMPTS[ref.type], name);
    if (answer !== null) this.session.rename(ref, answer);
  }

  addBadge(type) {
    const t = badgeType(type);
    const text = window.prompt(`${t.name} badge text (e.g. ${t.example}):`, t.example);
    if (text !== null) this.session.addBadge(type, text);
  }

  editBadge(ownerId, index) {
    const badge = this.session.owner(ownerId)?.badges?.[index];
    if (!badge) return;
    const text = window.prompt(`${badgeType(badge.type).name} badge text. Leave empty to remove it:`, badge.text);
    if (text !== null) this.session.setBadgeText(ownerId, badge, text);
  }

  addTrackerColumn() {
    this.session.addTrackerColumn();
    // The column appears left of the lanes, likely out of view.
    this.fitView();
  }

  addItem() {
    const item = this.session.addItem();
    if (item) this.startEdit(item.id);
  }

  // Add a box from a palette card, at a point or wherever there's room (see session.js).
  addCard(card, at = null) {
    return this.session.addCard(card, { at, viewY: this.visibleCenter().y });
  }

  // ---- text editing ------------------------------------------------------

  // Edit a box's or tracker item's text in place.
  startEdit(id) {
    this.fields.finish();
    const target = this.session.owner(id);
    if (!target || typeof target.text !== "string") return;
    const ta = h("textarea", { class: "box-editor", spellcheck: "false" });
    ta.value = target.text;
    const open = this.fields.attach(ta, {
      multiline: true,
      read: () => this.session.owner(id)?.text ?? null,
      write: (text) => this.session.setText(id, text),
      onClose: () => { this.editing = null; ta.remove(); this.render(); },
    });
    this.editing = { id, ta };
    this.wrap.append(ta);
    this.positionEditor();
    open(); // Focusing doesn't say so when the window is in the background.
    ta.focus();
    ta.select();
  }

  positionEditor() {
    if (!this.editing) return;
    const id = this.editing.id;
    const box = this.absBox(id) || this.layout.sidebar.items.find((i) => i.id === id);
    if (!box) return;
    const { x, y, k } = this.view;
    Object.assign(this.editing.ta.style, {
      left: `${box.x * k + x}px`,
      top: `${box.y * k + y}px`,
      width: `${box.w * k}px`,
      height: `${box.h * k}px`,
      fontSize: `${14 * k}px`,
      background: box.color || "#fff",
    });
  }

  // ---- pointer handling --------------------------------------------------

  // The id of the box, tracker item, or lane that an SVG element belongs to.
  ownerIdAt(el) {
    return el.closest("[data-box]")?.dataset.box || el.closest("[data-item]")?.dataset.item
      || el.closest("[data-lane]")?.dataset.lane;
  }

  // The badge an SVG element belongs to, or undefined.
  badgeAt(el) {
    const badgeEl = el.closest("[data-badge]");
    return badgeEl ? this.session.owner(this.ownerIdAt(el))?.badges?.[Number(badgeEl.dataset.badge)] : undefined;
  }

  pointerDown(e) {
    if (e.button !== 0) return;
    const t = e.target;
    const clicked = this.badgeAt(t);
    this.fields.finish();
    const pt = this.toWorld(e.clientX, e.clientY);
    const ghostEl = t.closest("[data-ghost]");
    const anchorEl = t.closest("[data-anchor]");
    const resizeEl = t.closest("[data-resize]");
    const boxEl = t.closest("[data-box]");
    const edgeEl = t.closest("[data-edge]");
    const laneEl = t.closest("[data-lane]");
    const addLaneEl = t.closest("[data-add-lane]");
    const itemEl = t.closest("[data-item]");
    const sectionEl = t.closest("[data-section]");
    const sidebarEl = t.closest("[data-sidebar]");
    const groupEl = t.closest("[data-group]");
    const ownerId = this.ownerIdAt(t);
    // Finishing a field can remove a badge, which moves the ones after it up.
    const badgeIndex = clicked ? this.session.owner(ownerId).badges.indexOf(clicked) : -1;
    const onBadge = badgeIndex >= 0;

    // Our own double-click detection: rendering replaces elements between
    // clicks, which makes native dblclick unreliable.
    const key = onBadge ? `badge:${ownerId}:${badgeIndex}`
      : boxEl && !anchorEl && !resizeEl ? `box:${boxEl.dataset.box}`
      : itemEl ? `item:${itemEl.dataset.item}`
      : sectionEl ? `section:${sectionEl.dataset.section}`
      : sidebarEl ? "sidebar"
      : groupEl ? `group:${groupEl.dataset.group}`
      : edgeEl ? `edge:${edgeEl.dataset.edge}`
      : laneEl ? `lane:${laneEl.dataset.lane}`
      : !ghostEl && !anchorEl && !resizeEl && !addLaneEl ? "empty" : null;
    const now = performance.now();
    const last = this.lastDown;
    this.lastDown = null;
    if (key && last && last.key === key && now - last.time < DOUBLE_CLICK_MS
        && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6) {
      // Defer until the mousedown that follows has finished moving focus,
      // otherwise it would immediately blur the text editor we open.
      setTimeout(() => this.doubleClick(key, pt), 0);
      return;
    }

    if (ghostEl) {
      const ghost = this.ghosts[Number(ghostEl.dataset.ghost)];
      if (ghost) this.session.connect(ghost.from, ghost.to);
      return;
    }
    if (addLaneEl) {
      this.session.addLane();
      return;
    }

    if (e.shiftKey && boxEl && !anchorEl && !resizeEl) {
      this.session.toggleBox(boxEl.dataset.box);
      return;
    }
    if (anchorEl && boxEl) {
      this.drag = { type: "connect", from: { box: boxEl.dataset.box, side: anchorEl.dataset.anchor }, pt, target: null };
    } else if (resizeEl && boxEl) {
      const { id, w, h: height } = M.getBox(this.chart, boxEl.dataset.box);
      this.drag = { type: "resize", start: pt, w, h: height, wide: this.layout.wide, resize: this.session.startResize(id) };
    } else if (boxEl) {
      const box = this.absBox(boxEl.dataset.box);
      // Clicking a badge selects it; dragging it still moves the box.
      this.session.select(onBadge ? { type: "badge", owner: box.id, index: badgeIndex } : { type: "box", id: box.id });
      // Uncovering a box is an edit, so it's saved.
      if (isCovered(this.layout.boxes.map(badgedArea), box.id)) this.session.bringToFront(box.id);
      this.drag = {
        type: "move", id: box.id, dx: pt.x - box.x, dy: pt.y - box.y,
        x: box.x, y: box.y, w: box.w, h: box.h, lanes: this.layout.lanes, moved: false,
      };
    } else if (groupEl) {
      this.session.select({ type: "group", id: groupEl.dataset.group });
    } else if (itemEl) {
      const id = itemEl.dataset.item;
      this.session.select(onBadge ? { type: "badge", owner: id, index: badgeIndex } : { type: "item", id });
    } else if (sectionEl) {
      this.session.select({ type: "section", id: sectionEl.dataset.section });
    } else if (sidebarEl) {
      this.session.select({ type: "sidebar", id: "sidebar" });
    } else if (edgeEl) {
      this.session.select({ type: "edge", id: edgeEl.dataset.edge });
    } else if (laneEl) {
      const id = laneEl.dataset.lane;
      this.session.select(onBadge ? { type: "badge", owner: id, index: badgeIndex } : { type: "lane", id });
    } else {
      this.session.select(null);
      this.drag = { type: "pan", sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
    }
    // After any edit above: a second click still has to count as a double-click.
    this.lastDown = key ? { key, time: now, x: e.clientX, y: e.clientY } : null;
    this.svg.setPointerCapture(e.pointerId);
    this.render();
  }

  doubleClick(key, pt) {
    const [kind, id, index] = key.split(":");
    if (kind === "badge") {
      this.editBadge(id, Number(index));
    } else if (kind === "box" || kind === "item") {
      this.startEdit(id);
    } else if (kind === "sidebar") {
      // Nothing to add on the column's background.
    } else if (kind in NAME_PROMPTS) {
      this.rename({ type: kind, id });
    } else {
      const box = this.addCard({ text: "", color: null }, pt);
      this.startEdit(box.id);
    }
  }

  // Lane a moving box would land in: where its vertical center is.
  dropLaneFor(d) {
    return laneAt({ lanes: d.lanes }, d.y + d.h / 2);
  }

  pointerMove(e) {
    const d = this.drag;
    if (!d) return;
    const pt = this.toWorld(e.clientX, e.clientY);
    if (d.type === "move") {
      const nx = M.clampX(pt.x - d.dx, d.w, boxMaxRight(this.chart)), ny = M.snap(pt.y - d.dy);
      if (nx === d.x && ny === d.y) return;
      d.x = nx;
      d.y = ny;
      this.lastDown = null; // A drag isn't the first half of a double-click.
      d.moved = true;
    } else if (d.type === "resize") {
      d.resize.to(d.w + pt.x - d.start.x, d.h + pt.y - d.start.y);
    } else if (d.type === "connect") {
      d.pt = pt;
      const over = boxAt(this.layout.boxes, pt);
      d.target = over && over.id !== d.from.box ? over.id : null;
    } else if (d.type === "pan") {
      this.view.x = d.vx + e.clientX - d.sx;
      this.view.y = d.vy + e.clientY - d.sy;
    }
    this.render();
  }

  // The browser took the pointer away in the middle of a drag, e.g. for a touch
  // gesture. Only a resize has changed the chart by then, so its size goes back.
  pointerCancel() {
    const d = this.drag;
    this.drag = null;
    if (d?.type === "resize") d.resize.cancel();
    this.render();
  }

  pointerUp(e) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.type === "connect" && d.target) {
      const target = this.absBox(d.target);
      const pt = this.toWorld(e.clientX, e.clientY);
      this.session.connect(d.from, { box: target.id, side: nearestSide(target, pt) });
    } else if (d.type === "move" && d.moved) {
      const lane = this.dropLaneFor(d);
      this.session.moveBox(d.id, lane.id, d.x, d.y - lane.top);
    } else if (d.type === "resize") {
      d.resize.drop();
    }
    this.render();
  }

  wheel(e) {
    e.preventDefault();
    const r = this.svg.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = clamp(this.view.k * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
    const ratio = k / this.view.k;
    this.view = { k, x: mx - (mx - this.view.x) * ratio, y: my - (my - this.view.y) * ratio };
    this.render();
  }

  zoomBy(factor) {
    const r = this.svg.getBoundingClientRect();
    this.wheel({ preventDefault() {}, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, deltaY: -Math.log(factor) / 0.0015 });
  }

  drop(e) {
    e.preventDefault();
    const raw = e.dataTransfer.getData("application/x-charflow") || e.dataTransfer.getData("text/plain");
    let card;
    try {
      card = JSON.parse(raw);
    } catch {
      return;
    }
    if (card && typeof card.text === "string") this.addCard(card, this.toWorld(e.clientX, e.clientY));
  }

  // ---- render ------------------------------------------------------------

  render() {
    const { selection } = this.session;
    const d = this.drag;
    const moving = d?.type === "move" && d.moved;
    // While a box is being dragged, lanes keep the geometry they had when the
    // drag started; the box floats and is assigned a lane on drop. Resizing
    // changes the box itself, so the page edge is held until it's done.
    this.layout = moving
      ? layoutChart(this.chart, { frozen: d.lanes, floating: { id: d.id, x: d.x, y: d.y } })
      : layoutChart(this.chart, d?.type === "resize" ? { wide: d.wide } : {});
    // The box being dragged is drawn over the others, as it will be once it's dropped.
    if (moving) this.layout.boxes.sort((a, b) => (a.id === d.id) - (b.id === d.id));
    this.ghosts = selection?.type === "box" && d?.type !== "connect"
      ? suggestEdges(this.layout.boxes, this.chart.edges, selection.id)
      : [];
    drawChart(this.viewport, this.chart, this.layout, {
      prefix: "cv",
      selection,
      ghosts: this.ghosts,
      connect: d?.type === "connect" ? d : null,
      dropLane: moving ? this.dropLaneFor(d).id : null,
      interactive: true,
    });
    // Keep the chart still on screen when the toolbar above it changes height
    // (it wraps to a second row for some selections).
    const top = this.svg.getBoundingClientRect().top;
    if (this.lastTop !== undefined && top !== this.lastTop) this.view.y -= top - this.lastTop;
    this.lastTop = top;
    const { x, y, k } = this.view;
    this.viewport.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
    this.svg.classList.toggle("connecting", d?.type === "connect");
    this.svg.classList.toggle("panning", d?.type === "pan");
    this.wrap.style.backgroundSize = `${GRID_PX * k}px ${GRID_PX * k}px`;
    this.wrap.style.backgroundPosition = `${x}px ${y}px`;
    this.positionEditor();
  }
}
