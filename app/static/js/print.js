// Builds a print-only copy of the chart on letter pages, in the chart's print
// orientation: one page, or several split between lanes when one page would
// print too small (see printPages in layout.js).

import { h, s } from "./dom.js";
import { fitViewBox } from "./geometry.js";
import { PAGE_W, PRINT_PAD, hasNotes, layoutBounds, layoutChart, orientation, printAspect, printPages } from "./layout.js";
import { createSvg, drawChart } from "./canvas.js";
import { characterSummary } from "./palette.js";


// `idPrefix` starts the ids of each page's arrowheads and clip. A page that
// shows a copy on screen as well (the view page) gives that copy another one,
// or the printed copy's references would point at the on-screen one.
export function buildPrintSheet(sheet, chartRecord, { idPrefix = "pr" } = {}) {
  const chart = chartRecord.data;
  const layout = layoutChart(chart);
  const bounds = layoutBounds(layout);
  const pages = printPages(layout);
  const notes = hasNotes(chart);
  sheet.classList.toggle("with-notes", notes);
  const portrait = orientation(chart) === "portrait";
  sheet.classList.toggle("portrait", portrait);
  setPageSize(portrait ? "portrait" : "landscape");
  // Each page shows its own lanes, cut from the whole chart. Pages are always at
  // least a full page wide, so they print at the same scale unless their lanes
  // run past the bottom. Notes make the chart area shorter, and repeat on every
  // page since their space is set aside anyway.
  sheet.replaceChildren(...pages.map((page, i) => {
    const prefix = i === 0 ? idPrefix : `${idPrefix}${i + 1}`;
    const svg = createSvg(prefix);
    const vb = fitViewBox({ ...bounds, y: page.top, h: page.bottom - page.top }, printAspect(chart),
      { padding: PRINT_PAD, minWidth: PAGE_W + 2 * PRINT_PAD });
    const g = s("g");
    if (pages.length > 1) {
      // Hide the lanes of other pages, where they'd show in the page's spare
      // space, or poke across a page break. Outer edges keep their padding.
      const top = i === 0 ? vb.y : page.top;
      const bottom = i === pages.length - 1 ? vb.y + vb.h : page.bottom;
      svg.querySelector("defs").append(
        s("clipPath", { id: `${prefix}-page` }, s("rect", { x: vb.x, y: top, width: vb.w, height: bottom - top })));
      g.setAttribute("clip-path", `url(#${prefix}-page)`);
    }
    svg.append(g);
    drawChart(g, chart, layout, { prefix });
    svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const title = pages.length > 1 ? `${chartRecord.name} · page ${i + 1} of ${pages.length}` : chartRecord.name;
    return h(
      "div",
      { class: "print-page" },
      h("header", { class: "print-header" }, characterSummary(chart.character), h("div", { class: "print-title" }, title)),
      svg,
      notes ? h("section", { class: "print-notes" }, h("b", {}, "Notes "), chart.character.notes.trim()) : null,
    );
  }));
}

// The @page size can't follow a class, so it lives in its own style element.
function setPageSize(orient) {
  let style = document.getElementById("print-page-size");
  if (!style) {
    style = h("style", { id: "print-page-size", media: "print" });
    document.head.append(style);
  }
  style.textContent = `@page { size: letter ${orient}; }`;
}
