import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  layoutChart, laneAt, layoutBounds, HEADER_W, LANE_PAD, MIN_LANE_H, CONTENT_W, PAGE_W, PAGE_H,
  BOX_MAX_RIGHT, BOX_MIN_X, BOX_MIN_Y, findSlot, endOfLane, boxMaxRight, HEADER_BADGES, headerInsets,
  hasNotes, pageHeight, printAspect, PRINT_W_IN, PRINT_H_IN, NOTES_H_IN, PRINT_SIZES_IN, orientation,
  printPages, MIN_PRINT_SCALE, WIDE_PORTRAIT_SCALE, PORTRAIT_PAGE_W, PRINT_PAD, isWidePortrait, pageWidth, portraitMaxRight,
} from "../../app/static/js/layout.js";
import { newChart, addBox, setSidebar } from "../../app/static/js/model.js";
import { SIDE_W, addItem } from "../../app/static/js/sidebar.js";
import { badgeOverhang, layoutBadges } from "../../app/static/js/badges.js";

test("empty default chart stacks five minimum-height lanes", () => {
  const layout = layoutChart(newChart());
  assert.deepEqual(layout.lanes.map((l) => l.name), ["Start of turn", "Attack", "Bonus Actions", "Reactions", "Other Actions"]);
  assert.deepEqual(layout.lanes.map((l) => l.top), [0, 110, 220, 330, 440].map((n) => (n / 110) * MIN_LANE_H));
  assert.equal(layout.height, 5 * MIN_LANE_H);
  assert.equal(layout.left, -HEADER_W);
  assert.equal(layout.width, PAGE_W);
});

test("lanes grow to fit boxes and push later lanes down", () => {
  const c = newChart();
  addBox(c, { lane: "l2", x: 100, y: 200, h: 70 });
  const layout = layoutChart(c);
  const attack = layout.lanes[1];
  assert.equal(attack.height, 200 + 70 + LANE_PAD);
  assert.equal(layout.lanes[2].top, attack.top + attack.height);
});

test("box positions become absolute", () => {
  const c = newChart();
  const b = addBox(c, { lane: "l3", x: 100, y: 30 });
  const abs = layoutChart(c).boxes.find((x) => x.id === b.id);
  assert.equal(abs.y, 2 * MIN_LANE_H + 30);
  assert.equal(abs.x, 100);
  assert.equal(c.boxes[0].y, 30, "stored box is not mutated");
});

test("width stays at one page however far right boxes are placed", () => {
  const c = newChart();
  addBox(c, { x: 2000, w: 160 });
  assert.equal(layoutChart(c).width, PAGE_W);
  assert.equal(c.boxes[0].x + c.boxes[0].w, BOX_MAX_RIGHT);
});

test("page height matches the printable aspect ratio", () => {
  assert.equal(PAGE_W, HEADER_W + CONTENT_W);
  assert.ok(Math.abs((PAGE_W + 8) / (PAGE_H + 8) - 1.5) < 0.01);
});

const B = (x, y, w = 160, h = 70) => ({ x, y, w, h });

test("findSlot keeps a free spot", () => {
  assert.deepEqual(findSlot([], B(200, 10)), { x: 200, y: 10 });
});

test("findSlot slides right past boxes in the way", () => {
  assert.deepEqual(findSlot([B(20, 10)], B(20, 10)), { x: 220, y: 10 });
});

test("findSlot wraps to a new row at the page edge", () => {
  const row = [20, 220, 420, 620, 820].map((x) => B(x, 10));
  assert.ok(820 + 160 <= BOX_MAX_RIGHT, "five boxes fit in a row");
  assert.deepEqual(findSlot(row, B(20, 10)), { x: BOX_MIN_X, y: 10 + 70 + 30 });
  // Starting right of the last box (e.g. "next to the selected box") wraps too.
  assert.deepEqual(findSlot(row, B(1040, 10)), { x: BOX_MIN_X, y: 110 });
});

test("endOfLane starts empty lanes at the top left", () => {
  assert.deepEqual(endOfLane([], { w: 160, h: 70 }), { x: BOX_MIN_X, y: BOX_MIN_Y });
});

test("endOfLane continues the lowest row, then wraps", () => {
  assert.deepEqual(endOfLane([B(20, 10), B(20, 110)], { w: 160, h: 70 }), { x: 220, y: 110 });
  const full = [20, 220, 420, 620, 820].map((x) => B(x, 10));
  assert.deepEqual(endOfLane(full, { w: 160, h: 70 }), { x: BOX_MIN_X, y: 110 });
});

test("frozen lanes and a floating box don't change lane geometry", () => {
  const c = newChart();
  const b = addBox(c, { lane: "l1", y: 300 });
  const before = layoutChart(c);
  const during = layoutChart(c, { frozen: before.lanes, floating: { id: b.id, x: 500, y: 5 } });
  assert.deepEqual(during.lanes.map((l) => [l.top, l.height]), before.lanes.map((l) => [l.top, l.height]));
  const abs = during.boxes.find((x) => x.id === b.id);
  assert.deepEqual([abs.x, abs.y], [500, 5]);
});

test("boxes with an unknown lane fall into the first lane", () => {
  const c = newChart();
  c.boxes.push({ id: "b9", lane: "zzz", x: 20, y: 10, w: 100, h: 50 });
  assert.equal(layoutChart(c).boxes[0].lane, "l1");
});

test("laneAt clamps above and below", () => {
  const layout = layoutChart(newChart());
  assert.equal(laneAt(layout, -50).id, "l1");
  assert.equal(laneAt(layout, MIN_LANE_H + 1).id, "l2");
  assert.equal(laneAt(layout, 99999).id, "l5");
  assert.equal(laneAt({ lanes: [] }, 0), null);
});

test("layoutBounds covers headers and all lanes", () => {
  const layout = layoutChart(newChart());
  assert.deepEqual(layoutBounds(layout), { x: -HEADER_W, y: 0, w: layout.width, h: layout.height });
});

test("badges hanging below a box make its lane taller", () => {
  const chart = newChart();
  const box = addBox(chart, { lane: "l1", x: 20, y: 10, w: 160, h: 70 });
  const plain = layoutChart(chart).lanes[0].height;
  box.badges = [{ type: "modifier", text: "2x + 9' reach" }];
  const tall = layoutChart(chart).lanes[0].height;
  const over = badgeOverhang(box).bottom;
  assert.ok(over > 20);
  assert.equal(tall, 10 + 70 + over + 20);
  assert.ok(tall > plain);
});

test("badges sticking out past the page edge widen the layout", () => {
  const chart = newChart();
  const box = addBox(chart, { lane: "l1", x: 5000 });
  assert.equal(layoutChart(chart).width, PAGE_W);
  box.badges = [{ type: "recharge", text: "SR" }, { type: "recharge", text: "LR" }];
  assert.ok(layoutChart(chart).width > PAGE_W);
});

test("a tracker column narrows the lanes but keeps the page width", () => {
  const chart = newChart();
  setSidebar(chart, true);
  const l = layoutChart(chart);
  assert.equal(l.width, PAGE_W);
  assert.equal(l.left, -HEADER_W - SIDE_W);
  assert.equal(l.lanesLeft, -HEADER_W);
  assert.equal(l.contentW, CONTENT_W - SIDE_W);
  assert.equal(boxMaxRight(chart), BOX_MAX_RIGHT - SIDE_W);
  // Four standard boxes still fit across a row.
  for (let i = 0; i < 5; i++) {
    const { x, y } = endOfLane(chart.boxes.filter((b) => b.lane === "l1"), { w: 160, h: 70 }, boxMaxRight(chart));
    addBox(chart, { lane: "l1", x, y });
  }
  const ys = chart.boxes.map((b) => b.y);
  assert.equal(ys.filter((y) => y === ys[0]).length, 4);
});

test("a tall tracker column makes the layout taller than the lanes", () => {
  const chart = newChart();
  setSidebar(chart, true);
  for (let i = 0; i < 40; i++) addItem(chart, { sectionId: "s1", text: `Item ${i}` });
  const l = layoutChart(chart);
  assert.ok(l.height > l.lanesHeight);
  assert.equal(l.height, l.sidebar.height);
});

test("lane headers: the flag fills the header column, and shrinks to keep its badges in the lane", () => {
  const c = newChart();
  const plain = layoutChart(c).lanes[0].header;
  assert.deepEqual(plain, { x: -HEADER_W + 10, y: 10, w: HEADER_W - 30, h: MIN_LANE_H - 20, shape: "flag", badges: [] });

  c.lanes[0].badges = [{ type: "cost", text: "1 FP each" }, { type: "duration", text: "1 minute" }, { type: "modifier", text: "2x" }];
  const layout = layoutChart(c);
  const lane = layout.lanes[0];
  const hd = lane.header;
  assert.ok(hd.y > lane.top + 10 && hd.x > -HEADER_W + 10, "the flag moves in to make room");
  // Every badge stays inside the lane and the header column.
  for (const b of layoutBadges(hd, HEADER_BADGES)) {
    assert.ok(hd.y + b.y - b.h / 2 >= lane.top, `${b.type} top`);
    assert.ok(hd.y + b.y + b.h / 2 <= lane.top + lane.height, `${b.type} bottom`);
    assert.ok(hd.x + b.x - b.w / 2 >= -HEADER_W, `${b.type} left`);
    assert.ok(hd.x + b.x + b.w / 2 <= 0, `${b.type} right`);
  }
  assert.equal(layout.lanes[1].top, lane.top + lane.height);
});

test("lane headers: a lane is tall enough for its header's badges", () => {
  const c = newChart();
  c.lanes[0].badges = ["cost", "duration", "recharge", "modifier"].map((type) => ({ type, text: "a long badge text here" }));
  const lane = layoutChart(c).lanes[0];
  assert.ok(lane.header.h >= 60);
  assert.equal(lane.height, lane.header.y - lane.top + lane.header.h + headerInsets(c.lanes[0]).bottom);
});

test("character notes shorten the printed chart area, and so the page height", () => {
  const c = newChart();
  assert.equal(pageHeight(c), PAGE_H);
  assert.equal(printAspect(c), PRINT_W_IN / PRINT_H_IN);
  c.character.notes = "   \n ";
  assert.equal(hasNotes(c), false, "blank notes don't count");
  c.character.notes = "Stay at range";
  assert.equal(hasNotes(c), true);
  assert.equal(printAspect(c), PRINT_W_IN / (PRINT_H_IN - NOTES_H_IN));
  assert.ok(pageHeight(c) < PAGE_H);
  const layout = layoutChart(c);
  assert.equal(layout.pageH, pageHeight(c));
  assert.equal(layout.notes, true);
});

test("portrait is a narrower, taller page that prints at the same size", () => {
  const c = newChart();
  assert.equal(orientation(c), "landscape");
  assert.equal(orientation({}), "landscape", "older charts print landscape");
  c.orientation = "portrait";
  const { w, h } = PRINT_SIZES_IN.portrait;
  assert.equal(printAspect(c), w / h);
  assert.ok(pageHeight(c) > 1.3 * PAGE_H);
  assert.ok(Math.abs((PORTRAIT_PAGE_W + 8) / (pageHeight(c) + 8) - w / h) < 0.01);
  // Canvas units per printed inch, so 14px text comes out the same in both.
  const perInch = (pageW, inches) => (pageW + 2 * PRINT_PAD) / inches;
  assert.ok(Math.abs(perInch(PORTRAIT_PAGE_W, w) / perInch(PAGE_W, PRINT_W_IN) - 1) < 0.01);
  c.character.notes = "Stay at range";
  assert.equal(printAspect(c), w / (h - NOTES_H_IN));
  const layout = layoutChart(c);
  assert.equal(layout.orientation, "portrait");
  assert.equal(layout.width, PORTRAIT_PAGE_W);
  assert.equal(layout.pageH, pageHeight(c));
});

const portrait = (boxes = [], extra = {}) => {
  const c = { ...newChart(), orientation: "portrait", ...extra };
  c.boxes = boxes.map((b, i) => ({ id: `b${i + 1}`, lane: "l1", text: "", badges: [], ...b }));
  return c;
};

test("each orientation has its own page edge, less the tracker column", () => {
  const edges = (c) => [boxMaxRight(c), boxMaxRight({ ...c, sidebar: { sections: [] } })];
  assert.deepEqual(edges(newChart()), [980, 780]);
  assert.deepEqual(edges(portrait()), [700, 500]);
});

test("a portrait chart is wide only while a box is past the portrait edge", () => {
  assert.equal(isWidePortrait(portrait([B(540, 10)])), false, "ends exactly on the edge");
  const wide = portrait([B(20, 10), B(550, 10), B(820, 10)]);
  assert.equal(isWidePortrait(wide), true);
  assert.equal(isWidePortrait({ ...wide, orientation: "landscape" }), false);
  assert.equal(boxMaxRight(wide), BOX_MAX_RIGHT);
  assert.equal(pageWidth(wide), PAGE_W);
  const layout = layoutChart(wide);
  assert.equal(layout.wide, true);
  assert.equal(layout.pastPortraitEdge, 2);
  assert.equal(layout.width, PAGE_W);
  assert.equal(layout.portraitMaxRight, portraitMaxRight(wide));
  // The tracker column moves the edge in.
  assert.equal(isWidePortrait(portrait([B(420, 10)])), false);
  assert.equal(isWidePortrait(portrait([B(420, 10)], { sidebar: { sections: [] } })), true);
});

test("a drag can hold the page edge while its box changes", () => {
  const fits = portrait([B(20, 10)]);
  assert.equal(layoutChart(fits).pageW, PORTRAIT_PAGE_W);
  const held = layoutChart(fits, { wide: true });
  assert.equal(held.pageW, PAGE_W);
  assert.equal(held.contentW, CONTENT_W);
  assert.equal(held.pastPortraitEdge, 0);
});

test("cards wrap after three boxes in portrait, two beside the tracker column", () => {
  const perRow = (c) => {
    const boxes = [];
    while (boxes.every((b) => b.y === 10)) boxes.push({ ...B(0, 0), ...endOfLane(boxes, { w: 160, h: 70 }, boxMaxRight(c)) });
    return boxes.length - 1;
  };
  assert.equal(perRow(portrait()), 3);
  assert.equal(perRow(portrait([], { sidebar: { sections: [] } })), 2);
  assert.equal(perRow(newChart()), 5);
});

test("a wide portrait page stops shrinking at the same text size as any other", () => {
  // One tall box in each of two lanes; `scale` is how far one page would shrink.
  const pagesAt = (scale, x) => {
    const c = portrait([B(x, 10)]);
    c.lanes = c.lanes.slice(0, 2);
    const total = Math.round(pageHeight(c) / scale);
    c.boxes[0].h = total - MIN_LANE_H - LANE_PAD - 10;
    const layout = layoutChart(c);
    assert.equal(layout.height, total);
    return printPages(layout).length;
  };
  assert.equal(pagesAt(0.8, 20), 1, "full-size portrait shrinks to 70%");
  assert.equal(pagesAt(0.8, 800), 2, "wide portrait already prints smaller, so it splits");
  assert.equal(pagesAt(0.95, 800), 1);
  assert.ok(0.95 * WIDE_PORTRAIT_SCALE > MIN_PRINT_SCALE);
});

// A made-up chart shaped like a player's: seven lanes 210, 810, 184, 294, 380,
// 200 and 120 px tall, a tracker column, and notes. Over three landscape pages tall.
const tallChart = () =>
  JSON.parse(readFileSync(new URL("./fixtures/tall-landscape.json", import.meta.url), "utf8")).data;

// Pages hold whole lanes, in order, each lane exactly once.
function assertWholeLanes(layout, pages) {
  assert.deepEqual(pages.flatMap((p) => p.lanes), layout.lanes.map((l) => l.id));
  assert.equal(pages[0].top, 0);
  assert.equal(pages.at(-1).bottom, layout.height);
  for (const [i, page] of pages.entries()) {
    const first = layout.lanes.find((l) => l.id === page.lanes[0]);
    if (i > 0) assert.equal(page.top, first.top, "a page starts at a lane's top");
    if (i > 0) assert.equal(page.top, pages[i - 1].bottom, "pages leave nothing out");
  }
}

test("a chart that fits prints on one page covering the whole chart", () => {
  const c = newChart();
  addBox(c, { lane: "l2", x: 100, y: 20, h: 70 });
  const layout = layoutChart(c);
  assert.deepEqual(printPages(layout), [
    { top: 0, bottom: layout.height, lanes: layout.lanes.map((l) => l.id), scale: 1 },
  ]);
});

test("a chart a little too tall still prints on one shrunk page", () => {
  const c = newChart();
  addBox(c, { lane: "l2", x: 100, y: 20, h: 300 });
  const layout = layoutChart(c);
  assert.ok(layout.height > layout.pageH && layout.pageH / layout.height >= MIN_PRINT_SCALE);
  const pages = printPages(layout);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].scale, layout.pageH / layout.height);
});

test("the tall chart splits between lanes onto three landscape pages", () => {
  const layout = layoutChart(tallChart());
  assert.ok(layout.pageH / layout.height < 0.35, "one page would print at about a third of the size");
  const pages = printPages(layout);
  assertWholeLanes(layout, pages);
  // The tracker column (826 px) prints on page 1, so page 1 holds the lanes it reaches.
  assert.deepEqual(pages.map((p) => p.lanes), [["l1", "l2"], ["l3", "l4"], ["l5", "l6", "l8"]]);
  assert.ok(pages[0].bottom >= layout.sidebar.height);
  assert.equal(pages[1].scale, 1);
  assert.ok(pages[2].scale >= MIN_PRINT_SCALE);
  assert.ok(pages[0].scale > 2 * (layout.pageH / layout.height), "page 1 prints over twice as large as before");
});

test("without the tracker column, the tallest lane gets its own page", () => {
  const chart = { ...tallChart(), sidebar: null };
  const layout = layoutChart(chart);
  const pages = printPages(layout);
  assertWholeLanes(layout, pages);
  // Four pages either way; this split keeps the smallest page largest.
  assert.deepEqual(pages.map((p) => p.lanes), [["l1"], ["l2"], ["l3", "l4"], ["l5", "l6", "l8"]]);
  assert.equal(pages[1].scale, layout.pageH / 810, "the 810 px lane is shrunk only to fit its own page");
  assert.ok(pages.every((p) => p.scale >= MIN_PRINT_SCALE));
});

test("in portrait the tall chart is wide, and prints on two pages without shrinking further", () => {
  const layout = layoutChart({ ...tallChart(), orientation: "portrait" });
  assert.equal(layout.wide, true);
  const pages = printPages(layout);
  assertWholeLanes(layout, pages);
  assert.equal(pages.length, 2);
  assert.ok(pages.every((p) => p.scale === 1));
});

test("a chart with no lanes prints on one page", () => {
  const layout = layoutChart({ ...newChart(), lanes: [] });
  assert.equal(printPages(layout).length, 1);
});
