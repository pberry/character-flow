// The share dialog: a chart's private edit link and its read-only view link.
// The links are the only way back to a chart, so this is shown right after a
// chart is created and from the editor's "Links" button. After an import, it also
// says what had to be changed.

import { copyButton, h } from "./dom.js";
import { repairReport } from "./transfer.js";

export const editUrl = (editKey) => `${location.origin}/#/edit/${editKey}`;
export const viewUrl = (viewKey) => `${location.origin}/#/view/${viewKey}`;

function linkRow(label, url, note) {
  const input = h("input", { readonly: true, value: url, "aria-label": label, class: "link-input" });
  const copy = copyButton("Copy", () => url, () => input.select());
  copy.addEventListener("click", () => input.select());
  return h("div", { class: "link-row" }, h("b", {}, label), h("div", { class: "link-field" }, input, copy), h("p", { class: "muted" }, note));
}

// What import changed in a file, ready to hand back to whatever edited it.
function repairsSection(repairs) {
  const report = h("textarea", { class: "problem-report", readonly: true, hidden: true, rows: 6, "aria-label": "Changes to copy" });
  report.value = repairReport(repairs, location.origin);
  const copy = copyButton("Copy these for your chatbot", () => report.value, () => {
    report.hidden = false;
    report.select();
  });
  return h("section", { class: "repairs" },
    h("h3", {}, "Some of the file was changed"),
    h("p", {}, "The chart imported, but not exactly as the file had it. Check these on the chart:"),
    h("ul", {}, repairs.map((r) => h("li", {}, r))),
    h("p", { class: "muted" }, copy, " If an AI assistant edited the file, paste them back to it to fix, then import its reply."),
    report);
}

export function showLinksDialog(record, { fresh = false, repairs = [] } = {}) {
  const dialog = h(
    "dialog",
    { class: "links-dialog" },
    h("h2", {}, fresh ? "Bookmark your chart" : "Links to this chart"),
    fresh
      ? h("p", { class: "warning" }, "There are no accounts: this link is the only way back to your chart. Bookmark it or keep a copy somewhere safe.")
      : null,
    linkRow("Edit link", editUrl(record.edit_key), "Private. Anyone with it can change or delete the chart."),
    linkRow("View link", viewUrl(record.view_key), "Safe to share with your table. It can be viewed, printed, and copied, never changed."),
    repairs.length ? repairsSection(repairs) : null,
    h("form", { method: "dialog" }, h("button", { class: "btn primary" }, "Done")),
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
