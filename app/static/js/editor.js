// The flowchart editor screen: top bar, selection toolbar, palette and canvas.

import * as api from "./api.js";
import { BADGE_TYPES, badgePathD, badgeType } from "./badges.js";
import { Canvas } from "./canvas.js";
import { h, s } from "./dom.js";
import { COLORS, GRID } from "./model.js";
import { ORIENTATIONS } from "./layout.js";
import { createOpenField } from "./open-field.js";
import { showLinksDialog } from "./links.js";
import { renderPalette } from "./palette.js";
import { buildPrintSheet } from "./print.js";
import { downloadChart } from "./transfer.js";
import { rememberChart } from "./recent.js";
import { createSaver } from "./saving.js";
import { SHAPES, shapePathD } from "./shapes.js";
import { createSession } from "./session.js";
import { MAX_COUNT } from "./sidebar.js";
import { GROUP_STYLES } from "./groups.js";

// What the top bar says about each state of the saver (see saving.js).
const SAVE_STATUS = {
  saved: () => "Saved",
  unsaved: () => "Unsaved changes",
  saving: () => "Saving…",
  retrying: () => "Not saved. Trying again…",
  failed: (reason) => `Save failed: ${reason}. Export keeps a copy.`,
};
// Arrow keys nudge the selected boxes one grid step; Shift moves five.
const NUDGE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const NUDGE_BIG = 5 * GRID;

function shapeIcon(shape) {
  const w = 24, ht = 18;
  const d = shapePathD(shape, w, ht);
  return s(
    "svg",
    { class: "shape-icon", width: w + 2, height: ht + 2, viewBox: `-1 -1 ${w + 2} ${ht + 2}`, "aria-hidden": "true" },
    d ? s("path", { d }) : s("rect", { width: w, height: ht, rx: 3 }),
  );
}

function badgeIcon(type, color = null) {
  const t = badgeType(type);
  const w = 16, ht = type === "duration" ? 10 : type === "modifier" ? 14 : 16;
  return s(
    "svg",
    { class: "badge-icon", width: 18, height: 18, viewBox: "-9 -9 18 18", "aria-hidden": "true" },
    s("path", { d: badgePathD(type, w, ht), fill: color || t.fill, stroke: t.stroke }),
  );
}

// Color swatches; `current` is the active value.
function swatches(current, onPick) {
  return COLORS.map((c) =>
    h("button", {
      class: `swatch${current === c.value ? " active" : ""}`,
      title: c.name,
      "aria-label": c.name,
      style: { background: c.value },
      onclick: () => onPick(c.value),
    }),
  );
}

// Badge chips and add buttons for a box, tracker item, or lane (`box`).
function badgeControls(canvas, session, box) {
  const chips = (box.badges || []).map((b, i) => {
    const name = badgeType(b.type)?.name || b.type;
    return h(
      "span",
      { class: "badge-chip" },
      h("button", { class: "btn chip-text", title: `Select this ${name.toLowerCase()} badge to edit or recolor it`,
        "aria-label": `Select ${name.toLowerCase()} badge ${b.text}`, onclick: () => session.select({ type: "badge", owner: box.id, index: i }) },
        badgeIcon(b.type, b.color), b.text),
      h("button", { class: "btn chip-remove", title: "Remove badge", "aria-label": `Remove ${name.toLowerCase()} badge ${b.text}`,
        onclick: () => session.setBadgeText(box.id, b, "") }, "×"),
    );
  });
  const adds = BADGE_TYPES.map((t) =>
    h("button", {
      class: "btn add-badge", title: `Add a ${t.name.toLowerCase()} badge, e.g. ${t.example}`,
      "aria-label": `Add ${t.name.toLowerCase()} badge`, onclick: () => canvas.addBadge(t.id),
    }, badgeIcon(t.id), `+ ${t.name}`),
  );
  return [h("span", { class: "label" }, "Badges"), ...chips, ...adds];
}

// A box's tick circles: type a number or use the arrows. 0 or empty removes them.
// The field shows the count that was stored, e.g. 50 becomes 20.
function countInput(session, attach, box) {
  const read = () => (box.count ? String(box.count) : "");
  const input = h("input", {
    class: "count-input", type: "number", min: 0, max: MAX_COUNT, step: 1, value: read(), placeholder: "0",
    "aria-label": "Tick circles", title: `Circles to mark uses in pencil (up to ${MAX_COUNT})`,
  });
  attach(input, { read, write: (value) => session.setCount(box.id, value) });
  return [h("span", { class: "label" }, "Tick circles"), input];
}

// Returns { leave, close }. `leave` saves what's left and says whether everything
// was saved; the editor keeps working until `close` unhooks it.
export function showEditor(container, chartRecord) {
  const chart = chartRecord.data;
  const status = h("span", { class: "status" }, "Saved");
  const nameEl = h("h1", { class: "chart-name", title: "Click to rename" }, chartRecord.name);
  const toolbar = h("div", { class: "toolbar" });
  const palette = h("aside", { class: "palette" });
  const wrap = h("div", { class: "canvas-wrap" });

  const saver = createSaver(chart, {
    async send(fields) {
      const updated = await api.updateChart(chartRecord.edit_key, fields);
      rememberChart(updated);
      return updated;
    },
    onState({ kind, reason = "" }) {
      status.textContent = SAVE_STATUS[kind](reason);
      status.title = reason;
      status.classList.toggle("error", kind === "retrying" || kind === "failed");
    },
  });

  // Text and number fields, in the toolbar and on the canvas.
  let typing = false;
  const fields = createOpenField({
    onTyping(value) {
      typing = value;
      saver.setTyping(value);
      showHistory();
    },
  });

  // Set while a toolbar field puts its text in the chart. Rebuilding the toolbar then
  // would replace the button being clicked, or the control that focus is moving to.
  let storingField = false;
  const attachField = (input, { read, write }) => fields.attach(input, {
    read,
    write(value) {
      storingField = true;
      try {
        write(value);
      } finally {
        storingField = false;
      }
    },
  });

  const session = createSession(chart, {
    // The toolbar comes before the canvas, which makes up for a change in its height.
    onUpdate(update) {
      if (update.edited) saver.edited();
      showHistory();
      showOrientation();
      if (update.selected || !storingField) renderToolbar();
      canvas.updated(update);
    },
  });

  // A toolbar field for the name of the selected lane, section, or group.
  function nameField(label, placeholder = "") {
    const ref = session.selection;
    const input = h("input", { class: "lane-name-input", value: session.nameOf(ref), placeholder, "aria-label": label });
    attachField(input, { read: () => session.nameOf(ref), write: (value) => session.rename(ref, value) });
    return input;
  }

  async function rename() {
    const name = window.prompt("Rename chart:", chartRecord.name);
    if (!name || !name.trim() || name.trim() === chartRecord.name) return;
    try {
      const updated = await saver.rename(name.trim());
      chartRecord.name = updated.name;
      nameEl.textContent = updated.name;
    } catch (err) {
      alert(err.message);
    }
  }

  function renderToolbar() {
    // Rebuilding takes away an open field, so what's typed in it goes in first.
    fields.finish();
    const { selection } = session;
    const selected = session.selected();
    const items = [];
    if (selection?.type === "box") {
      const box = selected;
      items.push(
        h("span", { class: "label" }, "Color"),
        swatches(box.color, (c) => session.setColor(c)),
        h("span", { class: "sep" }),
        h("span", { class: "label" }, "Shape"),
        SHAPES.map((sh) =>
          h("button", {
            class: `btn icon shape-btn${(box.shape || "rect") === sh.id ? " active" : ""}`,
            title: sh.name,
            "aria-label": sh.name,
            "aria-pressed": String((box.shape || "rect") === sh.id),
            onclick: () => session.setShape(sh.id),
          }, shapeIcon(sh.id)),
        ),
        h("span", { class: "sep" }),
        badgeControls(canvas, session, box),
        h("span", { class: "sep" }),
        countInput(session, attachField, box),
        h("span", { class: "sep" }),
        h("button", { class: "btn", onclick: () => canvas.startEdit(selection.id) }, "Edit text"),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Delete box"),
        h("button", { class: "btn", title: "Draw a bracket around this box", onclick: () => session.groupSelection() }, "Group"),
        h("span", { class: "hint" }, "Faint dashed arrows are suggestions — click one to keep it. Shift-click to select more boxes."),
      );
    } else if (selection?.type === "badge") {
      const badge = selected;
      const type = badgeType(badge.type);
      const ownerName = session.ownerRef(selection.owner).type;
      const text = h("input", { class: "lane-name-input", value: badge.text, "aria-label": "Badge text" });
      const ownerId = selection.owner;
      // Empty text removes the badge.
      attachField(text, {
        read: () => (session.owner(ownerId)?.badges?.includes(badge) ? badge.text : null),
        write: (value) => session.setBadgeText(ownerId, badge, value),
      });
      items.push(
        h("span", { class: "label" }, `${type.name} badge`),
        text,
        h("span", { class: "sep" }),
        h("span", { class: "label" }, "Color"),
        h("button", {
          class: `swatch default-color${badge.color ? "" : " active"}`,
          title: `Default ${type.name.toLowerCase()} color`,
          "aria-label": "Default color",
          style: { background: type.fill },
          onclick: () => session.setColor(null),
        }),
        swatches(badge.color, (c) => session.setColor(c)),
        h("span", { class: "sep" }),
        h("button", { class: "btn", onclick: () => session.selectOutward() }, `Select ${ownerName}`),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Remove badge"),
        h("span", { class: "hint" }, "Empty text removes the badge. Esc goes back to its " + ownerName + "."),
      );
    } else if (selection?.type === "lane") {
      const lane = selected;
      const i = chart.lanes.indexOf(lane);
      items.push(
        h("span", { class: "label" }, "Lane"),
        nameField("Lane name"),
        h("span", { class: "sep" }),
        h("span", { class: "label" }, "Color"),
        swatches(lane.color, (c) => session.setColor(c)),
        h("span", { class: "sep" }),
        badgeControls(canvas, session, lane),
        h("span", { class: "sep" }),
        h("button", { class: "btn icon", title: "Move lane up", "aria-label": "Move lane up", disabled: i === 0, onclick: () => session.moveSelection(-1) }, "↑"),
        h("button", { class: "btn icon", title: "Move lane down", "aria-label": "Move lane down", disabled: i === chart.lanes.length - 1, onclick: () => session.moveSelection(1) }, "↓"),
        h("button", { class: "btn", onclick: () => session.addLane(lane.id) }, "Add lane below"),
        h("button", { class: "btn danger", disabled: chart.lanes.length <= 1, onclick: () => canvas.deleteSelection() }, "Delete lane"),
        h("span", { class: "hint" }, "Click palette cards to add them to this lane."),
      );
    } else if (selection?.type === "boxes") {
      items.push(
        h("span", { class: "label" }, `${selection.ids.length} boxes selected`),
        h("button", { class: "btn primary", title: "Draw a bracket around these boxes", onclick: () => session.groupSelection() }, "Group"),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Delete boxes"),
        h("span", { class: "hint" }, "Shift-click boxes to add or remove them."),
      );
    } else if (selection?.type === "group") {
      const group = selected;
      items.push(
        h("span", { class: "label" }, "Group"),
        nameField("Group label", "No label"),
        h("span", { class: "sep" }),
        h("span", { class: "label" }, "Style"),
        GROUP_STYLES.map((st) =>
          h("button", {
            class: `btn${group.style === st.id ? " active" : ""}`,
            "aria-pressed": String(group.style === st.id),
            onclick: () => session.setGroupStyle(st.id),
          }, st.name),
        ),
        h("span", { class: "sep" }),
        h("button", { class: "btn danger", title: "Remove the bracket; the boxes stay", onclick: () => canvas.deleteSelection() }, "Ungroup"),
        h("span", { class: "hint" }, `${group.boxes.length} box${group.boxes.length === 1 ? "" : "es"} · Shift-click a box to add it or take it out.`),
      );
    } else if (selection?.type === "item") {
      const item = selected;
      const list = chart.sidebar.sections.find((s) => s.items.includes(item)).items;
      const i = list.indexOf(item);
      items.push(
        h("span", { class: "label" }, "Tracker item"),
        h("button", { class: "btn", onclick: () => canvas.startEdit(item.id) }, "Edit text"),
        h("span", { class: "sep" }),
        h("span", { class: "label" }, "Color"),
        swatches(item.color || "#ffffff", (c) => session.setColor(c)),
        h("span", { class: "sep" }),
        h("span", { class: "label" }, "Tick circles"),
        h("button", { class: "btn icon", "aria-label": "Fewer tick circles", title: "Fewer tick circles", disabled: item.count <= 0, onclick: () => session.setCount(item.id, item.count - 1) }, "−"),
        h("span", { class: "count", "aria-label": "Tick circles" }, String(item.count)),
        h("button", { class: "btn icon", "aria-label": "More tick circles", title: "More tick circles", disabled: item.count >= MAX_COUNT, onclick: () => session.setCount(item.id, item.count + 1) }, "+"),
        h("span", { class: "sep" }),
        badgeControls(canvas, session, item),
        h("span", { class: "sep" }),
        h("button", { class: "btn icon", title: "Move item up", "aria-label": "Move item up", disabled: i === 0, onclick: () => session.moveSelection(-1) }, "↑"),
        h("button", { class: "btn icon", title: "Move item down", "aria-label": "Move item down", disabled: i === list.length - 1, onclick: () => session.moveSelection(1) }, "↓"),
        h("button", { class: "btn", onclick: () => canvas.addItem() }, "Add item below"),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Delete item"),
      );
    } else if (selection?.type === "section") {
      const section = selected;
      const i = chart.sidebar.sections.indexOf(section);
      items.push(
        h("span", { class: "label" }, "Section"),
        nameField("Section name"),
        h("button", { class: "btn", onclick: () => canvas.addItem() }, "Add item"),
        h("span", { class: "sep" }),
        h("button", { class: "btn icon", title: "Move section up", "aria-label": "Move section up", disabled: i === 0, onclick: () => session.moveSelection(-1) }, "↑"),
        h("button", { class: "btn icon", title: "Move section down", "aria-label": "Move section down", disabled: i === chart.sidebar.sections.length - 1, onclick: () => session.moveSelection(1) }, "↓"),
        h("button", { class: "btn", onclick: () => session.addSection(section.id) }, "Add section below"),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Delete section"),
      );
    } else if (selection?.type === "sidebar") {
      items.push(
        h("span", { class: "label" }, "Tracker column"),
        h("button", { class: "btn", onclick: () => session.addSection() }, "Add section"),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Remove tracker column"),
        h("span", { class: "hint" }, "Click a section heading to add items to it. Gear, resources, healing, conditions — anything that isn't part of the turn."),
      );
    } else if (selection?.type === "edge") {
      items.push(
        h("button", { class: "btn", onclick: () => canvas.rename(selection) }, "Edit label"),
        h("button", { class: "btn danger", onclick: () => canvas.deleteSelection() }, "Delete arrow"),
      );
    } else {
      items.push(
        chart.sidebar ? null : h("button", { class: "btn", onclick: () => canvas.addTrackerColumn() }, "Add tracker column"),
        h("span", { class: "hint" },
          "Click a lane header to edit it or fill it from the palette · drag cards into a lane · double-click a lane for a blank box · drag from a box's side dots to connect"),
      );
    }
    // Drop placeholders for controls that don't apply (null would render as text).
    toolbar.replaceChildren(...items.flat().filter((el) => el != null));
  }

  // Print orientation is saved with the chart; the page edges follow it.
  const orientBtns = ORIENTATIONS.map((o) =>
    h("button", { class: "btn", "data-orientation": o, title: `Print ${o}`, onclick: () => setOrientation(o) },
      o[0].toUpperCase() + o.slice(1)));
  function showOrientation() {
    for (const btn of orientBtns) {
      const on = btn.dataset.orientation === chart.orientation;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", String(on));
    }
  }
  function setOrientation(o) {
    session.setOrientation(o);
  }
  showOrientation();

  // Text still being typed counts as the last edit.
  function undo() {
    fields.finish();
    session.undo();
  }
  function redo() {
    fields.finish();
    session.redo();
  }
  const undoBtn = h("button", { class: "btn icon history", title: "Undo (Ctrl/Cmd+Z)", "aria-label": "Undo", onclick: undo }, "↶");
  const redoBtn = h("button", { class: "btn icon history", title: "Redo (Ctrl/Cmd+Shift+Z)", "aria-label": "Redo", onclick: redo }, "↷");
  function showHistory() {
    undoBtn.disabled = !session.canUndo && !typing;
    redoBtn.disabled = !session.canRedo;
  }
  showHistory();

  // The paper has to match the screen, typing included.
  function preparePrint() {
    fields.finish();
    buildPrintSheet(document.getElementById("print-sheet"), chartRecord);
  }
  function print() {
    preparePrint();
    window.print();
  }

  const editorEl = h(
    "div",
    { class: "editor" },
    h(
      "header",
      { class: "topbar" },
      h("a", { class: "btn", href: "#/" }, "← Home"),
      nameEl,
      h("a", { class: "btn", href: `#/edit/${chartRecord.edit_key}/intro` }, "Edit character"),
      h("button", { class: "btn", title: "Edit and view links for this chart", onclick: () => showLinksDialog(chartRecord) }, "Links"),
      h("button", { class: "btn", title: "Download this chart as a file to keep as a backup", onclick: () => downloadChart(chartRecord) }, "Export"),
      h("span", { class: "spacer" }),
      status,
      undoBtn,
      redoBtn,
      h("button", { class: "btn", title: "Zoom out", onclick: () => canvas.zoomBy(1 / 1.2) }, "−"),
      h("button", { class: "btn", title: "Zoom in", onclick: () => canvas.zoomBy(1.2) }, "+"),
      h("button", { class: "btn", onclick: () => canvas.fitView() }, "Fit"),
      h("button", { class: "btn", onclick: () => saver.saveNow() }, "Save"),
      ...orientBtns,
      h("button", { class: "btn primary", onclick: print }, "Print"),
    ),
    toolbar,
    h("div", { class: "workspace" }, palette, wrap),
  );
  nameEl.addEventListener("click", rename);
  container.replaceChildren(editorEl);

  const canvas = new Canvas(wrap, session, fields);
  renderPalette(palette, chart.character, (item) => canvas.addCard(item));
  renderToolbar();
  requestAnimationFrame(() => canvas.fitView());

  function onKey(e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      fields.finish();
      saver.saveNow();
      return;
    }
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || e.target.isContentEditable) return;
    // The chart behind an open dialog stays as it is, and Enter presses a focused button or link.
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Enter" && (tag === "BUTTON" || tag === "A")) return;
    const key = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === "z" || key === "y")) {
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      canvas.deleteSelection();
    } else if (e.key === "Escape") {
      // From a badge, Escape goes back to the badge's box (or item or lane).
      session.selectOutward();
    } else if (e.key === "Enter" && (session.selection?.type === "box" || session.selection?.type === "item")) {
      e.preventDefault();
      canvas.startEdit(session.selection.id);
    } else if (e.key in NUDGE && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const [dx, dy] = NUDGE[e.key].map((n) => n * (e.shiftKey ? NUDGE_BIG : GRID));
      if (session.nudge(dx, dy)) e.preventDefault();
    }
  }
  function onBeforeUnload(e) {
    fields.finish();
    if (saver.hasUnsaved()) {
      saver.settle();
      e.preventDefault();
    }
  }
  const onOnline = () => saver.retryNow();
  document.addEventListener("keydown", onKey);
  window.addEventListener("beforeprint", preparePrint);
  window.addEventListener("beforeunload", onBeforeUnload);
  window.addEventListener("online", onOnline);

  return {
    leave() {
      fields.finish();
      return saver.settle();
    },
    close() {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeprint", preparePrint);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("online", onOnline);
      saver.close();
    },
  };
}
