// Export and import: one chart as one JSON file, so players can keep their own
// backups. A file holds the chart's name and data and never its keys, since
// files get passed around. Importing always makes a new chart with new links.
//
// `data.version` (CHART_VERSION) is the file's only version number. Adding an
// optional field needs no bump: unknown fields are kept, and normalizeChart fills
// in missing ones. A breaking change bumps it, and must keep old files importing:
// upgrade them here, before they're checked.

import { CHART_VERSION, isNewerVersion, normalizeChart } from "./model.js";
import { SIDES } from "./geometry.js";

export const FILE_FORMAT = "character-flow-chart";
// Far above the server's 128 KiB limit on a chart, which applies to the chart
// without the file's indentation. This only keeps a wrong file from being read.
export const MAX_FILE_BYTES = 1024 * 1024;

const DAMAGED = "This chart file is damaged";
// Enough to fix a file in one go without burying the player in a list.
export const MAX_PROBLEMS = 25;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string";
// A value from the file, short enough to quote in a message.
const quote = (v) => {
  const text = JSON.stringify(v) ?? String(v);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
};

// A chart file that can't be imported. `problems` lists everything wrong with it,
// so the player (or the AI assistant that edited it) can fix it all at once.
export class ChartFileError extends Error {
  constructor(message, problems = []) {
    super(message);
    this.name = "ChartFileError";
    const extra = problems.length - MAX_PROBLEMS;
    this.problems = extra > 0 ? [...problems.slice(0, MAX_PROBLEMS), `…and ${extra} more`] : problems;
  }

  // Whether the problems say more than the message, so they're worth listing.
  get hasDetails() {
    return this.problems.length > 1 || (this.problems.length === 1 && !this.message.includes(this.problems[0]));
  }
}

function damaged(problems) {
  const message = problems.length === 1 ? `${DAMAGED}: ${problems[0]}.` : `${DAMAGED} (${problems.length} problems).`;
  return new ChartFileError(message, problems);
}

// Collects problems instead of stopping at the first one. Each check that finds
// a list missing returns null, so checks that depend on it are skipped rather
// than reporting the same fault over and over.
class Checker {
  problems = [];

  check(ok, problem) {
    if (!ok) this.problems.push(problem);
    return Boolean(ok);
  }

  // Checks each object in a list. Returns the list's objects, or null when there's no list.
  list(list, label, checkItem) {
    if (!this.check(Array.isArray(list), `its ${label} list is missing`)) return null;
    const items = [];
    list.forEach((item, i) => {
      const name = `${label} ${i + 1}`;
      if (!this.check(isObject(item), `${name} is unreadable`)) return;
      items.push(item);
      checkItem(item, isText(item.id) && item.id ? `${name} (${item.id})` : name);
    });
    return items;
  }

  // The ids of `items`, after reporting any that are repeated.
  ids(items, label) {
    const seen = new Set();
    const repeated = new Set();
    for (const { id } of items) (seen.has(id) ? repeated : seen).add(id);
    for (const id of repeated) this.check(false, `its ${label} id ${quote(id)} is used more than once`);
    return seen;
  }

  character(character) {
    if (!this.check(isObject(character), "its character is missing")) return;
    for (const [key, label] of [["abilities", "ability"], ["weapons", "weapon"], ["spells", "spell"], ["features", "feature"]]) {
      this.list(character[key], label, (item, name) => this.check(isText(item.name), `${name} has no name`));
    }
  }

  lanes(lanes) {
    const items = this.list(lanes, "lane", (lane, name) => {
      this.check(isText(lane.id) && isText(lane.name) && isText(lane.color), `${name} is incomplete`);
    });
    if (!items) return null;
    this.check(lanes.length > 0, "it has no lanes");
    return this.ids(items, "lane");
  }

  // `laneIds` is null when the lanes couldn't be read.
  boxes(boxes, laneIds) {
    const items = this.list(boxes, "box", (box, name) => {
      this.check(isText(box.id), `${name} has no id`);
      if (laneIds) this.check(laneIds.has(box.lane), `${name} is in lane ${quote(box.lane)}, which doesn't exist`);
      this.check(Number.isFinite(box.x) && Number.isFinite(box.y), `${name} has no position`);
      this.check(box.w > 0 && box.h > 0 && Number.isFinite(box.w) && Number.isFinite(box.h), `${name} has no size`);
      this.check(isText(box.text) && isText(box.color), `${name} is incomplete`);
    });
    return items && this.ids(items, "box");
  }

  // `boxIds` is null when the boxes couldn't be read.
  edges(edges, boxIds) {
    this.list(edges, "arrow", (edge, name) => {
      for (const [key, word] of [["from", "start"], ["to", "end"]]) {
        const end = edge[key];
        if (!this.check(isObject(end), `${name} has no ${word} (${key})`)) continue;
        if (boxIds) this.check(boxIds.has(end.box), `${name}'s ${word} is box ${quote(end.box)}, which doesn't exist`);
        this.check(SIDES.includes(end.side), `${name}'s ${word} side ${quote(end.side)} isn't one of ${SIDES.join(", ")}`);
      }
    });
  }

  // Checks what normalizeChart can't repair (it would crash) or would repair by
  // dropping content without saying so. All of a file imports, or none of it.
  chart(data) {
    this.character(data.character);
    const laneIds = this.lanes(data.lanes);
    const boxIds = this.boxes(data.boxes, laneIds);
    this.edges(data.edges, boxIds);
    this.check(data.sidebar == null || isObject(data.sidebar), "its tracker column is unreadable");
    this.check(data.groups === undefined || Array.isArray(data.groups), "its groups are unreadable");
  }
}

function checkVersion(checker, version) {
  if (isNewerVersion(version)) {
    throw new Error("This file was made by a newer version of Character Flow. Reload this page and try again.");
  }
  checker.check(version === CHART_VERSION, `it has an unknown chart version (${quote(version)}; it should be ${CHART_VERSION})`);
}

// The { name, data } in a chart file's text. Otherwise throws an Error that can be
// shown to the player: a ChartFileError when the file could be fixed.
export function parseChartFile(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (err) {
    throw new ChartFileError("This file isn't valid JSON, so it may be damaged or incomplete.", [err.message]);
  }
  if (!isObject(file) || file.format !== FILE_FORMAT) {
    throw new ChartFileError("This isn't a Character Flow chart file.",
      isObject(file) ? [`its "format" is ${quote(file.format)}, not "${FILE_FORMAT}"`] : []);
  }
  const checker = new Checker();
  checker.check(isText(file.name) && file.name.trim(), "it has no chart name");
  if (checker.check(isObject(file.data), "it has no chart data")) {
    checkVersion(checker, file.data.version);
    checker.chart(file.data);
  }
  if (checker.problems.length) throw damaged(checker.problems);
  return { name: file.name.trim(), data: normalizeChart(file.data) };
}

// What to tell an AI assistant about a file that wouldn't import.
export function problemReport(err, origin = "https://characterflow.app") {
  const problems = err.problems?.length ? ["", "Problems:", ...err.problems.map((p) => `- ${p}`)] : [];
  return [
    `Character Flow couldn't import this chart file. ${err.message}`,
    ...problems,
    "",
    "Please fix these problems, change nothing else, and reply with the complete file as JSON.",
    `The file format is described at ${formatGuideUrl(origin)}`,
  ].join("\n");
}

export async function readChartFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is too large to be a chart.");
  return parseChartFile(await file.text());
}

// en-CA writes dates as YYYY-MM-DD, in the player's own time zone.
export function exportFilename(name, now = new Date()) {
  const safe = name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "chart";
  return `${safe}-${now.toLocaleDateString("en-CA")}.json`;
}

// Files are often handed to an AI assistant to edit, so each one says where its
// format is described (see app/static/chart-format.md). Import ignores both notes.
export const formatGuideUrl = (origin) => `${origin}/chart-format.md`;
export const schemaUrl = (origin) => `${origin}/schema/chart-v${CHART_VERSION}.json`;

export function exportChart({ name, data }, now = new Date(), origin = "https://characterflow.app") {
  const file = {
    $schema: schemaUrl(origin),
    help: `A Character Flow chart. To edit it, read ${formatGuideUrl(origin)} first. Keep "format" and `
      + `"data.version" unchanged, keep ids unique, and reply with the whole file as JSON.`,
    format: FILE_FORMAT,
    exported_at: now.toISOString(),
    name,
    data,
  };
  return { filename: exportFilename(name, now), text: `${JSON.stringify(file, null, 2)}\n` };
}

// Downloads what's on screen, including changes that haven't autosaved yet.
export function downloadChart(record) {
  const { filename, text } = exportChart(record, new Date(), location.origin);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
