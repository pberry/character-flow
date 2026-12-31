// Dragging on the chart: moving a box, resizing one, or pulling an arrow out of one.
// A drag is only a preview. The chart stays as it was, page edge included, until the
// drop makes one edit, so cancelling a drag is just forgetting it, and a save in the
// middle of one can't pick up something half done. Points are in chart coordinates;
// the canvas turns pointer events into them and draws the preview.
//
// Each function starts a drag at the point `from`, and returns
//   to(point)    the pointer moved. Returns whether the preview changed.
//   layout()     the chart laid out as it looks during the drag.
//   drop(point)  ends the drag, and makes the edit if there is one.
//   dropLane     the id of the lane the box would land in, or null.
//   connect      the arrow being pulled, { from, pt, target }, or null.

import { boxAt, nearestSide } from "./geometry.js";
import { boxMaxRight, isWidePortrait, laneAt, layoutChart } from "./layout.js";
import * as M from "./model.js";

// The box floats free, over the others, and gets its lane on the drop. Until then
// the lanes keep the places they had in `layout`, so they don't jump around.
export function startMove(session, layout, id, from) {
  const { chart } = session;
  const { lanes } = layout;
  const box = layout.boxes.find((b) => b.id === id);
  let { x, y } = box;
  let moved = false;
  const lane = () => laneAt({ lanes }, y + box.h / 2);
  return {
    to(point) {
      const nx = M.clampX(point.x - from.x + box.x, box.w, boxMaxRight(chart));
      const ny = M.snap(point.y - from.y + box.y);
      if (nx === x && ny === y) return false;
      x = nx;
      y = ny;
      moved = true;
      return true;
    },
    layout() {
      if (!moved) return layoutChart(chart);
      const floating = layoutChart(chart, { frozen: lanes, floating: { id, x, y } });
      floating.boxes.sort((a, b) => (a.id === id) - (b.id === id));
      return floating;
    },
    drop() {
      if (moved) session.moveBox(id, lane().id, x, y - lane().top);
    },
    get dropLane() { return moved ? lane().id : null; },
    connect: null,
  };
}

export function startResize(session, id, from) {
  const { chart } = session;
  const { w, h } = M.getBox(chart, id);
  let size = { w, h };
  return {
    to(point) {
      const next = M.fitSize(chart, id, w + point.x - from.x, h + point.y - from.y);
      if (!next || (next.w === size.w && next.h === size.h)) return false;
      size = next;
      return true;
    },
    // The lanes make room as the box grows, but the page keeps the edge it has.
    layout() {
      const boxes = chart.boxes.map((b) => (b.id === id ? { ...b, ...size } : b));
      return layoutChart({ ...chart, boxes }, { wide: isWidePortrait(chart) });
    },
    drop() {
      if (size.w !== w || size.h !== h) session.resizeBox(id, size.w, size.h);
    },
    dropLane: null,
    connect: null,
  };
}

// `side` is the side of the box the arrow starts from.
export function startConnect(session, id, side, from) {
  const { chart } = session;
  const boxUnder = (point) => {
    const over = boxAt(layoutChart(chart).boxes, point);
    return over && over.id !== id ? over : null;
  };
  let pt = from;
  let target = null;
  return {
    to(point) {
      pt = point;
      target = boxUnder(point)?.id ?? null;
      return true;
    },
    layout: () => layoutChart(chart),
    drop(point) {
      const box = boxUnder(point);
      if (box) session.connect({ box: id, side }, { box: box.id, side: nearestSide(box, point) });
    },
    dropLane: null,
    // Nothing to draw if the box has been deleted meanwhile.
    get connect() { return M.getBox(chart, id) && { from: { box: id, side }, pt, target }; },
  };
}
